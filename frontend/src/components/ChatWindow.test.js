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
  useSocket: () => ({
    socket: mockSocket,
    serverTime: null,
    onlineUserIds: new Set(),
  }),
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

const spacerHeight = () => {
  const spacer = document.querySelector(".conversation-scroll-spacer");
  return parseFloat(spacer?.style.height) || 0;
};

// `baseContentHeight` excludes the temporary scroll spacer, like the real
// `.conversation-content` element. Browser scroll containers also clamp
// scrollTop to [0, scrollHeight - clientHeight]; mirror that here so tests
// catch alignment that is impossible without enough bottom room.
const makeScroller = (baseContentHeight, viewportHeight = 0) => {
  const conversation = document.querySelector(".conversation");
  const content = document.querySelector(".conversation-content");
  const totalContentHeight = () => baseContentHeight() + spacerHeight();
  const scrollHeight = () => Math.max(viewportHeight, totalContentHeight());
  let scrollTop = 0;

  Object.defineProperty(content, "scrollHeight", {
    configurable: true,
    get: totalContentHeight,
  });
  Object.defineProperty(conversation, "scrollTop", {
    configurable: true,
    get: () => scrollTop,
    set: (value) => {
      const maxScroll = Math.max(0, scrollHeight() - viewportHeight);
      scrollTop = Math.min(Math.max(0, value), maxScroll);
    },
  });
  Object.defineProperty(conversation, "scrollHeight", {
    configurable: true,
    get: scrollHeight,
  });
  Object.defineProperty(conversation, "clientHeight", {
    configurable: true,
    get: () => viewportHeight,
  });
  conversation.style.paddingTop = "0";
  conversation.style.paddingBottom = "0";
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

test("shows the caption and top of an image last message instead of its bottom", async () => {
  const resolveHistory = deferredHistory();
  render(<ChatWindow friend_recipient={friend} closeChat={jest.fn()} />);
  const baseHeight = 740;
  const conversation = makeScroller(() => baseHeight, 200);

  Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains("conversation")) return rect(100);
    if (this.dataset?.messageId === "m2") {
      const scroller = this.closest(".conversation");
      const currentScroll = scroller ? scroller.scrollTop : 0;
      return rect(100 + 640 - currentScroll);
    }
    return rect(0);
  };

  await act(async () => {
    resolveHistory([
      {
        id: "m1",
        sender_id: "friend",
        recipient_id: "me",
        content: "older message",
        image_url: null,
        status: "read",
        created_at: "2026-01-01T00:00:00",
      },
      {
        id: "m2",
        sender_id: "friend",
        recipient_id: "me",
        content: "caption above photo",
        image_url: "/uploads/b.png?token=t",
        status: "read",
        created_at: "2026-01-01T00:01:00",
      },
    ]);
  });

  expect(conversation.scrollTop).toBe(640);
  expect(spacerHeight()).toBe(100);
  const lastMessage = document.querySelector('[data-message-id="m2"]');
  const bubble = lastMessage.querySelector(".me-receiver");
  expect(bubble.firstChild).toHaveTextContent("caption above photo");
  expect(lastMessage.querySelector("img")).toBeInTheDocument();
});

test("aligns an unread image-only message to its top", async () => {
  const resolveHistory = deferredHistory();
  render(<ChatWindow friend_recipient={friend} closeChat={jest.fn()} />);
  const baseHeight = 790;
  const conversation = makeScroller(() => baseHeight, 200);

  Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains("conversation")) return rect(100);
    if (this.dataset?.messageId === "m2") {
      const scroller = this.closest(".conversation");
      const currentScroll = scroller ? scroller.scrollTop : 0;
      return rect(100 + 700 - currentScroll);
    }
    return rect(0);
  };

  await act(async () => {
    resolveHistory([
      {
        id: "m1",
        sender_id: "friend",
        recipient_id: "me",
        content: "read message",
        image_url: null,
        status: "read",
        created_at: "2026-01-01T00:00:00",
      },
      {
        id: "m2",
        sender_id: "friend",
        recipient_id: "me",
        content: "",
        image_url: "/uploads/unread.png?token=t",
        status: "sent",
        created_at: "2026-01-01T00:01:00",
      },
    ]);
  });

  expect(conversation.scrollTop).toBe(700);
  expect(spacerHeight()).toBe(110);
  expect(
    document.querySelector('[data-message-id="m2"] img')
  ).toBeInTheDocument();
});

test("aligns a newly received image message to its top", async () => {
  const resolveHistory = deferredHistory();
  render(<ChatWindow friend_recipient={friend} closeChat={jest.fn()} />);
  let baseHeight = 300;
  const conversation = makeScroller(() => baseHeight, 200);
  const onNewMessage = mockSocket.on.mock.calls.find(
    ([event]) => event === "new_message"
  )[1];

  Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains("conversation")) return rect(100);
    if (this.dataset?.messageId === "m-new") {
      const scroller = this.closest(".conversation");
      const currentScroll = scroller ? scroller.scrollTop : 0;
      return rect(100 + 420 - currentScroll);
    }
    return rect(0);
  };

  await act(async () => {
    resolveHistory([
      {
        id: "m1",
        sender_id: "friend",
        recipient_id: "me",
        content: "old message",
        image_url: null,
        status: "read",
        created_at: "2026-01-01T00:00:00",
      },
    ]);
  });
  expect(conversation.scrollTop).toBe(100);

  await act(async () => {
    baseHeight = 500;
    onNewMessage({
      id: "m-new",
      sender_id: "friend",
      recipient_id: "me",
      content: "",
      image_url: "/uploads/new.png?token=t",
      status: "sent",
      created_at: "2026-01-01T00:01:00",
    });
  });

  expect(conversation.scrollTop).toBe(420);
  expect(spacerHeight()).toBe(120);
  expect(
    document.querySelector('[data-message-id="m-new"] img')
  ).toBeInTheDocument();
});

test("pads a short conversation so a small image last message still aligns to the top", async () => {
  const resolveHistory = deferredHistory();
  render(<ChatWindow friend_recipient={friend} closeChat={jest.fn()} />);
  // Content (including the image) is shorter than the 200px viewport.
  const conversation = makeScroller(() => 120, 200);

  Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains("conversation")) return rect(100);
    if (this.dataset?.messageId === "m2") {
      const scroller = this.closest(".conversation");
      const currentScroll = scroller ? scroller.scrollTop : 0;
      return rect(100 + 20 - currentScroll);
    }
    return rect(0);
  };

  await act(async () => {
    resolveHistory([
      {
        id: "m1",
        sender_id: "friend",
        recipient_id: "me",
        content: "tiny note",
        image_url: null,
        status: "read",
        created_at: "2026-01-01T00:00:00",
      },
      {
        id: "m2",
        sender_id: "me",
        recipient_id: "friend",
        content: "",
        image_url: "/uploads/small.png?token=t",
        status: "read",
        created_at: "2026-01-01T00:01:00",
      },
    ]);
  });

  // Need 20 (offset) + 200 (viewport) - 120 (content) = 100px of spacer.
  expect(spacerHeight()).toBe(100);
  expect(conversation.scrollTop).toBe(20);
  expect(
    document.querySelector('[data-message-id="m2"] img')
  ).toBeInTheDocument();
});
