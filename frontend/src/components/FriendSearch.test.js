import { act, fireEvent, render, screen } from "@testing-library/react";
import FriendSearch from "./FriendSearch";
import { API_USERS_SEARCH, SEARCH_DEBOUNCE_MS } from "../services/constants";

const mockApiFetch = jest.fn();

jest.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ apiFetch: mockApiFetch }),
}));

const renderSearch = () =>
  render(
    <FriendSearch
      alreadyRequested={[]}
      alreadyReceivedRequests={[]}
      alreadyFriends={[]}
      addFriend={jest.fn()}
      cancelRequest={jest.fn()}
      acceptRequest={jest.fn()}
      rejectRequest={jest.fn()}
    />
  );

beforeEach(() => {
  jest.useFakeTimers();
  mockApiFetch.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
});

test("searches automatically after the debounce delay", async () => {
  mockApiFetch.mockResolvedValue([{ id: "u1", username: "bobby" }]);
  renderSearch();
  const input = screen.getByLabelText("Search users by username");

  fireEvent.change(input, { target: { value: "bo" } });
  expect(mockApiFetch).not.toHaveBeenCalled();

  act(() => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
  });
  expect(mockApiFetch).not.toHaveBeenCalled();

  await act(async () => {
    jest.advanceTimersByTime(1);
  });

  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(mockApiFetch).toHaveBeenCalledWith(`${API_USERS_SEARCH}q=bo`);
  expect(screen.getByText("bobby")).toBeInTheDocument();
});

test("restarts the debounce timer when the user keeps typing", async () => {
  mockApiFetch.mockResolvedValue([]);
  renderSearch();
  const input = screen.getByLabelText("Search users by username");
  const half = Math.floor(SEARCH_DEBOUNCE_MS / 2);

  fireEvent.change(input, { target: { value: "b" } });
  act(() => {
    jest.advanceTimersByTime(half);
  });
  fireEvent.change(input, { target: { value: "bo" } });
  act(() => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
  });

  expect(mockApiFetch).not.toHaveBeenCalled();

  await act(async () => {
    jest.advanceTimersByTime(1);
  });

  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(mockApiFetch).toHaveBeenCalledWith(`${API_USERS_SEARCH}q=bo`);
});

test("Enter searches immediately and cancels the pending debounce", async () => {
  mockApiFetch.mockResolvedValue([]);
  renderSearch();
  const input = screen.getByLabelText("Search users by username");

  fireEvent.change(input, { target: { value: "bo" } });
  await act(async () => {
    fireEvent.submit(input.closest("form"));
  });

  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(mockApiFetch).toHaveBeenCalledWith(`${API_USERS_SEARCH}q=bo`);

  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 2);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);
});
