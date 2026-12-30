import { render, screen } from "@testing-library/react";
import App from "./App";

beforeEach(() => {
  localStorage.clear();
});

test("redirects unauthenticated users to the login form", () => {
  render(<App />);
  expect(screen.getByRole("button", { name: "Login" })).toBeInTheDocument();
  expect(screen.getByText("Don't have an account")).toBeInTheDocument();
});
