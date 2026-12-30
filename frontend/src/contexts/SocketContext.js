import { createContext, useContext, useEffect, useState } from "react";
import io from "socket.io-client";
import { useAuth } from "./AuthContext";
import { BACKEND_URI } from "../services/constants";

const SocketContext = createContext(null);

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const [socketError, setSocketError] = useState(null);
  const { user, token } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId || !token) {
      setSocket(null);
      setSocketError(null);
      return undefined;
    }

    // Send the JWT in the Socket.IO handshake payload (not the URL) so it never
    // ends up in proxy/access logs.
    const newSocket = io(BACKEND_URI, { auth: { token } });
    const onConnect = () => setSocketError(null);
    const onConnectError = (error) =>
      setSocketError(error?.message || "Connection error");
    newSocket.on("connect", onConnect);
    newSocket.on("connect_error", onConnectError);
    setSocket(newSocket);

    return () => {
      newSocket.off("connect", onConnect);
      newSocket.off("connect_error", onConnectError);
      newSocket.disconnect();
      setSocket(null);
    };
  }, [userId, token]);

  return (
    <SocketContext.Provider value={{ socket, socketError }}>
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error("useSocket must be used inside a SocketProvider");
  }
  return context;
};
