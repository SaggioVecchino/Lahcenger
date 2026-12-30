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
      return <span className="search-result-note">✓ Already friend</span>;
    }

    if (sentRequest != null) {
      return (
        <>
          <span className="search-result-note">Already requested</span>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => cancelRequest(sentRequest)}
          >
            Cancel request
          </button>
        </>
      );
    }

    if (receivedRequest != null) {
      return (
        <>
          <span className="search-result-note">
            This user sent you a friend request
          </span>
          <button
            type="button"
            className="btn btn-success btn-sm"
            onClick={() => acceptRequest(receivedRequest)}
          >
            Accept
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={() => rejectRequest(receivedRequest)}
          >
            Reject
          </button>
        </>
      );
    }

    return (
      <button
        type="button"
        className="btn btn-primary btn-sm"
        onClick={() => addFriend(user)}
      >
        Add as a friend
      </button>
    );
  };

  return (
    <div className="search-result-row">
      <span className="search-result-username">{user.username}</span>
      <span className="search-result-action">{helper()}</span>
    </div>
  );
}
