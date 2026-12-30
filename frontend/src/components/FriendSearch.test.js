import { act, fireEvent, render, screen } from "@testing-library/react";
import FriendSearch from "./FriendSearch";
import {
  API_USERS_SEARCH,
  SEARCH_CACHE_TTL_MS,
  SEARCH_DEBOUNCE_MS,
} from "../services/constants";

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

const searchedQuery = (callIndex) => mockApiFetch.mock.calls[callIndex][0];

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
  expect(searchedQuery(0)).toBe(`${API_USERS_SEARCH}q=bo`);
  expect(mockApiFetch.mock.calls[0][1].signal).toBeDefined();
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
  expect(searchedQuery(0)).toBe(`${API_USERS_SEARCH}q=bo`);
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
  expect(searchedQuery(0)).toBe(`${API_USERS_SEARCH}q=bo`);

  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 2);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);
});

test("the 0.8s/1.2s typing scenario triggers two searches", async () => {
  mockApiFetch.mockResolvedValue([]);
  renderSearch();
  const input = screen.getByLabelText("Search users by username");

  fireEvent.change(input, { target: { value: "abcd" } });
  act(() => {
    jest.advanceTimersByTime(800);
  });
  expect(mockApiFetch).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "abcde" } });
  await act(async () => {
    jest.advanceTimersByTime(1200);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(searchedQuery(0)).toBe(`${API_USERS_SEARCH}q=abcde`);

  fireEvent.change(input, { target: { value: "abcdef" } });
  await act(async () => {
    jest.advanceTimersByTime(1000);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(2);
  expect(searchedQuery(1)).toBe(`${API_USERS_SEARCH}q=abcdef`);
});

test("reuses cached results for the same query within 10 seconds", async () => {
  mockApiFetch.mockResolvedValue([{ id: "u1", username: "bobby" }]);
  renderSearch();
  const input = screen.getByLabelText("Search users by username");
  const form = input.closest("form");

  fireEvent.change(input, { target: { value: "bo" } });
  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText("bobby")).toBeInTheDocument();

  await act(async () => {
    fireEvent.submit(form);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);

  fireEvent.change(input, { target: { value: "BO" } });
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    jest.advanceTimersByTime(SEARCH_CACHE_TTL_MS - 1);
  });
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    jest.advanceTimersByTime(2);
  });
  await act(async () => {
    fireEvent.submit(form);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(2);
});

test("does not restart an in-flight search for the same query", async () => {
  let resolveRequest;
  mockApiFetch.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveRequest = resolve;
      })
  );
  renderSearch();
  const input = screen.getByLabelText("Search users by username");
  const form = input.closest("form");

  fireEvent.change(input, { target: { value: "bo" } });
  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    fireEvent.submit(form);
    fireEvent.submit(form);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolveRequest([]);
  });
});

test("aborts an in-flight search when the query changes", async () => {
  let capturedSignal;
  mockApiFetch.mockImplementation((url, { signal }) => {
    capturedSignal = signal;
    return new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => {
        const error = new Error("Aborted");
        error.name = "AbortError";
        reject(error);
      });
    });
  });
  renderSearch();
  const input = screen.getByLabelText("Search users by username");

  fireEvent.change(input, { target: { value: "abc" } });
  await act(async () => {
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
  });
  expect(mockApiFetch).toHaveBeenCalledTimes(1);
  expect(capturedSignal.aborted).toBe(false);

  await act(async () => {
    fireEvent.change(input, { target: { value: "abcd" } });
  });
  expect(capturedSignal.aborted).toBe(true);
});
