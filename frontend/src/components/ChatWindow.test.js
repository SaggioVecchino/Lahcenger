import { act, fireEvent, render, screen } from "@testing-library/react";
import ChatWindow from "./ChatWindow";

const mockApiFetch = jest.fn();
const mockUser = { id: "me", username: "me" };
const mockSocket = {
  connected: true,
  on: jest.fn(),
  off: jest.fn(),
  emit: jest.fn(),
};

jest.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ apiFetch: mockApiFetch, user: mockUser }),
}));

jest.mock("../contexts/SocketContext", () => ({
  useSocket: () => ({ socket: mockSocket, serverTime: null }),
}));

jest.mock("../hooks/useCurrentlyWriting", () => () => ({ heIsWriting: false }));

const friend = { id: "friend", username: "bob" };

const rect = (top) => ({
  top,
  bottom: top,
  left: 0,
  right: 0,
  width: 100,
  height: 40,
  x: 0,
  y: top,
  toJSON: () => {},
});

const imageMessage = {
  id: "m1",
  sender_id: "friend",
  recipient_id: "me",
  content: "",
  image_url: "/uploads/a.png?token=t",
  status: "read",
  created_at: "2026-01-01T00:00:00",
};

const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;

afterEach(() => {
  Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
  jest.clearAllMocks();
});

const deferredHistory = () => {
  let resolveHistory;
  mockApiFetch.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveHistory = resolve;
      })
  );
  return (history) => resolveHistory(history);
};

const makeScroller = (scrollHeight) => {
  const conversation = document.querySelector(".conversation");
  let scrollTop = 0;
  Object.defineProperty(conversation, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value) => {
      scrollTop = value;
    },
  });
  Object.defineProperty(conversation, "scrollHeight", {
    configurable: true,
    get: () => scrollHeight(),
  });
  conversation.style.paddingTop = "0";
  return conversation;
};

test("scrolls to the first unread message and stays anchored as images above load", async () => {
  const resolveHistory = deferredHistory();
  const history = [
    imageMessage,
    {
      id: "m2",
      sender_id: "friend",
      recipient_id: "me",
      content: "read text",
      image_url: null,
      status: "read",
      created_at: "2026-01-01T00:01:00",
    },
    {
      id: "m3",
      sender_id: "friend",
      recipient_id: "me",
      content: "unread text",
      image_url: null,
      status: "sent",
      created_at: "2026-01-01T00:02:00",
    },
    {
      id: "m4",
      sender_id: "me",
      recipient_id: "friend",
      content: "my reply",
      image_url: null,
      status: "sent",
      created_at: "2026-01-01T00:03:00",
    },
  ];

  render(<ChatWindow friend_recipient={friend} closeChat={jest.fn()} />);
  const conversation = makeScroller(() => 800);
  let unreadOffset = 400;

  Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains("conversation")) return rect(100);
    if (this.dataset?.messageId === "m3") {
      const scroller = this.closest(".conversation");
      const currentScroll = scroller ? scroller.scrollTop : 0;
      return rect(100 + unreadOffset - currentScroll);
    }
    return rect(0);
  };

  await act(async () => {
    resolveHistory(history);
  });

  expect(screen.getByText("unread text")).toBeInTheDocument();
  // Container top is 100, unread message is 400px down: align it to the top.
  expect(conversation.scrollTop).toBe(400);

  // An image above finishes loading and grows by 250px: keep the unread
  // message pinned to the top instead of leaving it shifted down.
  const image = document.querySelector('[data-message-id="m1"] img');
  unreadOffset = 650;
  fireEvent.load(image);
  expect(conversation.scrollTop).toBe(650);

  // Once the user scrolls away, a later image load must not snap them back.
  conversation.scrollTop = 120;
  fireEvent.scroll(conversation);
  unreadOffset = 900;
  fireEvent.load(image);
  expect(conversation.scrollTop).toBe(120);
});

test("scrolls to the bottom when there are no unread messages, including after images load", async () => {
  const resolveHistory = deferredHistory();
  let scrollHeight = 600;

  render(<ChatWindow friend_recipient={friend} closeChat={jest.fn()} />);
  const conversation = makeScroller(() => scrollHeight);
  Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains("conversation")) return rect(100);
    return rect(0);
  };

  await act(async () => {
    resolveHistory([
      imageMessage,
      {
        id: "m2",
        sender_id: "friend",
        recipient_id: "me",
        content: "latest read message",
        image_url: null,
        status: "read",
        created_at: "2026-01-01T00:01:00",
      },
    ]);
  });

  expect(screen.getByText("latest read message")).toBeInTheDocument();
  expect(conversation.scrollTop).toBe(600);

  const image = document.querySelector('[data-message-id="m1"] img');
  scrollHeight = 950;
  fireEvent.load(image);
  expect(conversation.scrollTop).toBe(950);
});
