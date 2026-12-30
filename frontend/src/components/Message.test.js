import { fireEvent, render, screen } from "@testing-library/react";
import Message from "./Message";

const photoMessage = {
  id: "m1",
  sender_id: "friend",
  recipient_id: "me",
  content: "",
  image_url: "/uploads/photo.png?token=abc",
  status: "read",
  created_at: "2026-01-01T00:00:00",
};

test("opens a photo in a full-size lightbox and closes it with the button or Escape", () => {
  render(
    <Message
      message={photoMessage}
      userId="me"
      isLastMessage
      messageArea={{ current: null }}
      socket={null}
    />
  );

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "View photo full size" }));
  expect(
    screen.getByRole("dialog", { name: "Enlarged photo" })
  ).toBeInTheDocument();
  expect(
    screen.getByAltText("Shared attachment enlarged")
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Close photo preview" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "View photo full size" }));
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("closes the lightbox when clicking the dark backdrop", () => {
  render(
    <Message
      message={photoMessage}
      userId="me"
      isLastMessage
      messageArea={{ current: null }}
      socket={null}
    />
  );

  fireEvent.click(screen.getByRole("button", { name: "View photo full size" }));
  fireEvent.click(screen.getByRole("dialog", { name: "Enlarged photo" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
