import { useSocket } from "../contexts/SocketContext";
import "../styles/presence.css";

export default function PresenceDot({ userId }) {
  const { onlineUserIds } = useSocket();
  const online = onlineUserIds.has(userId);
  const label = online ? "Online" : "Offline";
  return (
    <span
      className={`presence-dot${online ? " is-online" : ""}`}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}
