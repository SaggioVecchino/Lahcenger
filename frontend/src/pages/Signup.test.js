import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Signup from "./Signup";

const mockLogin = jest.fn();

jest.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ login: mockLogin }),
}));

const renderSignup = () =>
  render(
    <MemoryRouter>
      <Signup />
    </MemoryRouter>
  );

const fillForm = (username, password, confirmPassword) => {
  fireEvent.change(screen.getByLabelText("Username"), {
    target: { value: username },
  });
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: confirmPassword },
  });
};

beforeEach(() => {
  mockLogin.mockReset();
  global.fetch = jest.fn();
});

afterEach(() => {
  delete global.fetch;
});

test("blocks signup when the passwords do not match", async () => {
  renderSignup();
  fillForm("alice", "password123", "password124");
  fireEvent.click(screen.getByRole("button", { name: "Signup" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Passwords do not match."
  );
  expect(global.fetch).not.toHaveBeenCalled();
  expect(mockLogin).not.toHaveBeenCalled();
});

test("shows live password strength and match feedback", () => {
  renderSignup();
  fireEvent.change(screen.getByLabelText("Password"), {
    target: { value: "Password123!" },
  });

  const meter = screen.getByRole("meter", { name: "Password strength" });
  expect(meter).toHaveAttribute("aria-valuenow", "5");
  expect(screen.getByText("Strong")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "Password123!" },
  });
  expect(screen.getByRole("status")).toHaveTextContent("Passwords match");
  expect(screen.getByLabelText("Confirm password")).toHaveAttribute(
    "aria-invalid",
    "false"
  );

  fireEvent.change(screen.getByLabelText("Confirm password"), {
    target: { value: "Password123?" },
  });
  expect(screen.getByRole("status")).toHaveTextContent(
    "Passwords do not match"
  );
  expect(screen.getByLabelText("Confirm password")).toHaveAttribute(
    "aria-invalid",
    "true"
  );
});

test("submits signup only when the passwords match", async () => {
  global.fetch.mockResolvedValue({
    ok: true,
    status: 201,
    json: () => Promise.resolve({ username: "alice" }),
  });
  mockLogin.mockResolvedValue({ success: true });

  renderSignup();
  fillForm("alice", "password123", "password123");
  fireEvent.click(screen.getByRole("button", { name: "Signup" }));

  await waitFor(() => {
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
  const [, options] = global.fetch.mock.calls[0];
  expect(JSON.parse(options.body)).toEqual({
    username: "alice",
    password: "password123",
  });
  await waitFor(() => {
    expect(mockLogin).toHaveBeenCalledWith("alice", "password123");
  });
});
