import { render, screen } from "@testing-library/react";
import PresenceDot from "./PresenceDot";

jest.mock("../contexts/SocketContext", () => ({
  useSocket: () => ({ onlineUserIds: new Set(["bob"]) }),
}));

test("is green for an online user", () => {
  render(<PresenceDot userId="bob" />);
  expect(screen.getByRole("img", { name: "Online" })).toHaveClass("is-online");
});

test("is grey for an offline user", () => {
  render(<PresenceDot userId="carol" />);
  expect(screen.getByRole("img", { name: "Offline" })).not.toHaveClass(
    "is-online"
  );
});
