export function ResultPersonSearch({
  user,
  isFriend = false,
  sentRequest = null,
  receivedRequest = null,
  acceptRequest = null,
  rejectRequest = null,
  cancelRequest = null,
  addFriend = null,
}) {
  const helper = () => {
    if (isFriend) {
      return <span>(Already friend)</span>;
    }

    if (sentRequest != null) {
      return (
        <span>
          Already requested
          <button type="button" onClick={() => cancelRequest(sentRequest)}>
            Cancel request
          </button>
        </span>
      );
    }

    if (receivedRequest != null) {
      return (
        <span>
          This user sent you a friend request
          <button type="button" onClick={() => acceptRequest(receivedRequest)}>
            Accept
          </button>
          <button type="button" onClick={() => rejectRequest(receivedRequest)}>
            Reject
          </button>
        </span>
      );
    }

    return (
      <button type="button" onClick={() => addFriend(user)}>
        Add as a friend
      </button>
    );
  };

  return (
    <span>
      <span>{user.username}</span>
      <span>{helper()}</span>
    </span>
  );
}
