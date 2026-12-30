import { act, render } from "@testing-library/react";
import io from "socket.io-client";
import { AuthProvider } from "./AuthContext";
import { SocketProvider, useSocket } from "./SocketContext";
import { LOCAL_STORAGE_NAME } from "../services/constants";

jest.mock("socket.io-client", () => jest.fn());

const makeFakeSocket = () => {
  const listeners = {};
  const managerListeners = {};
  const add = (store, event, fn) => {
    (store[event] = store[event] || []).push(fn);
  };
  const remove = (store, event, fn) => {
    store[event] = (store[event] || []).filter((entry) => entry !== fn);
  };
  return {
    connected: false,
    active: true,
    on: jest.fn((event, fn) => add(listeners, event, fn)),
    off: jest.fn((event, fn) => remove(listeners, event, fn)),
    io: {
      on: jest.fn((event, fn) => add(managerListeners, event, fn)),
      off: jest.fn((event, fn) => remove(managerListeners, event, fn)),
    },
    connect: jest.fn(),
    disconnect: jest.fn(),
    trigger(event, ...args) {
      (listeners[event] || []).forEach((fn) => fn(...args));
    },
    triggerManager(event, ...args) {
      (managerListeners[event] || []).forEach((fn) => fn(...args));
    },
  };
};

let ctx;
function Consumer() {
  ctx = useSocket();
  return null;
}

let fakeSocket;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(
    LOCAL_STORAGE_NAME,
    JSON.stringify({ token: "token-1", id: "user-1", username: "alice" })
  );
  global.fetch = jest.fn(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) })
  );
  fakeSocket = makeFakeSocket();
  io.mockReturnValue(fakeSocket);
});

afterEach(() => {
  jest.restoreAllMocks();
  delete global.fetch;
});

const renderProvider = async () => {
  let result;
  await act(async () => {
    result = render(
      <AuthProvider>
        <SocketProvider>
          <Consumer />
        </SocketProvider>
      </AuthProvider>
    );
  });
  return result;
};

test("connects with auth token and infinite auto-reconnect", async () => {
  const view = await renderProvider();

  expect(io).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({
      auth: { token: "token-1" },
      reconnection: true,
      reconnectionAttempts: Infinity,
      timeout: 10000,
    })
  );
  expect(ctx.socket).toBe(fakeSocket);

  act(() => {
    fakeSocket.connected = true;
    fakeSocket.trigger("connect");
    fakeSocket.trigger("connected", {
      server_time: "2026-01-01T00:00:00.000000",
    });
  });
  expect(ctx.connectionStatus).toBe("connected");
  expect(ctx.serverTime).toBe("2026-01-01T00:00:00.000000");
  expect(ctx.socketError).toBeNull();

  view.unmount();
});

test("reports reconnecting state and retries when the browser comes online", async () => {
  const view = await renderProvider();

  act(() => {
    fakeSocket.trigger("connect");
  });
  act(() => {
    fakeSocket.connected = false;
    fakeSocket.trigger("disconnect", "transport close");
  });
  expect(ctx.connectionStatus).toBe("reconnecting");
  expect(ctx.socketError).toMatch(/reconnecting/i);

  fakeSocket.connect.mockClear();
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  expect(fakeSocket.connect).toHaveBeenCalled();

  act(() => {
    fakeSocket.connected = true;
    fakeSocket.trigger("connect");
  });
  expect(ctx.connectionStatus).toBe("connected");
  expect(ctx.socketError).toBeNull();

  view.unmount();
});

test("clears the session when the server rejects an expired token", async () => {
  const view = await renderProvider();

  act(() => {
    fakeSocket.active = false;
    fakeSocket.trigger("connect_error", new Error("Token expired"));
  });

  expect(localStorage.getItem(LOCAL_STORAGE_NAME)).toBeNull();
  expect(fakeSocket.disconnect).toHaveBeenCalled();

  view.unmount();
});

test("tracks which friends are online", async () => {
  const view = await renderProvider();
  expect([...ctx.onlineUserIds]).toEqual([]);

  act(() => {
    fakeSocket.trigger("presence_state", { online_user_ids: ["bob"] });
  });
  expect([...ctx.onlineUserIds]).toEqual(["bob"]);

  act(() => {
    fakeSocket.trigger("presence_changed", { user_id: "carol", online: true });
    fakeSocket.trigger("presence_changed", { user_id: "bob", online: false });
  });
  expect([...ctx.onlineUserIds]).toEqual(["carol"]);

  act(() => {
    fakeSocket.trigger("disconnect", "transport close");
  });
  expect([...ctx.onlineUserIds]).toEqual([]);

  view.unmount();
});
