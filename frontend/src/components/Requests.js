import { ACCEPT_REQUEST, REJECT_REQUEST } from "../services/constants";

export default function Requests({
  sentRequests,
  incomingRequests,
  respondRequest,
  cancelRequest,
}) {
  return (
    <>
      {sentRequests.length > 0 && (
        <section className="requests-section">
          <h3>Sent requests:</h3>
          <ul className="requests-list">
            {sentRequests.map((r) => (
              <li key={r.request_id}>
                <span className="request-name">{r.to_username}</span>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => cancelRequest(r)}
                >
                  Cancel request
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {incomingRequests.length > 0 && (
        <section className="requests-section">
          <h3>Incoming requests:</h3>
          <ul className="requests-list">
            {incomingRequests.map((r) => (
              <li key={r.request_id}>
                <span className="request-name">{r.from_username}</span>
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={() => respondRequest(r, ACCEPT_REQUEST)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => respondRequest(r, REJECT_REQUEST)}
                >
                  Reject
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
