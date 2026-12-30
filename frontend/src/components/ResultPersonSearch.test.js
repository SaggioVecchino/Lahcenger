import { fireEvent, render, screen } from "@testing-library/react";
import { ResultPersonSearch } from "./ResultPersonSearch";

const bob = { id: "u1", username: "bob" };

test("shows accept/reject for an incoming request instead of Add friend", () => {
  const acceptRequest = jest.fn();
  const rejectRequest = jest.fn();
  const addFriend = jest.fn();
  const receivedRequest = {
    request_id: "r1",
    from_user_id: "u1",
    from_username: "bob",
  };

  render(
    <ResultPersonSearch
      user={bob}
      receivedRequest={receivedRequest}
      acceptRequest={acceptRequest}
      rejectRequest={rejectRequest}
      addFriend={addFriend}
    />
  );

  expect(screen.queryByText("Add as a friend")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  expect(acceptRequest).toHaveBeenCalledWith(receivedRequest);
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(rejectRequest).toHaveBeenCalledWith(receivedRequest);
  expect(addFriend).not.toHaveBeenCalled();
});

test("offers Add friend for a stranger", () => {
  const addFriend = jest.fn();
  render(<ResultPersonSearch user={bob} addFriend={addFriend} />);
  fireEvent.click(screen.getByRole("button", { name: "Add as a friend" }));
  expect(addFriend).toHaveBeenCalledWith(bob);
});
