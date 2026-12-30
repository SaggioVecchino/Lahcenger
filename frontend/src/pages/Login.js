import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import LoginSignupForm from "../components/LoginSignupForm";

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (username, password) => {
    setError(null);
    setLoading(true);
    try {
      const { success, message } = await login(username, password);
      if (success) {
        navigate("/", { replace: true });
      } else {
        setError(message || "Login failed");
      }
    } catch {
      setError("Unexpected error, please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginSignupForm
      onSubmit={handleSubmit}
      isLoginPage={true}
      loading={loading}
      error={error}
    />
  );
}
