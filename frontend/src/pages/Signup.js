import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import LoginSignupForm from "../components/LoginSignupForm";
import { API_SIGNUP } from "../services/constants";
import { isPasswordAcceptable } from "../services/utils";

export default function Signup() {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (username, password, confirmPassword) => {
    if (!username) {
      setError("Username is required.");
      return;
    }
    if (!isPasswordAcceptable(password)) {
      setError(
        "Password must be at least 8 characters and include both letters and numbers."
      );
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      let res;
      try {
        res = await fetch(API_SIGNUP, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
        });
      } catch (err) {
        console.error("Signup request failed:", err);
        setError(
          "Cannot reach the server. Check that the backend is running and that CORS_ORIGINS allows this page's origin."
        );
        return;
      }
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (!res.ok) {
        setError(data?.message || "Signup failed");
        return;
      }
      const { success } = await login(username, password);
      if (success) {
        navigate("/", { replace: true });
      } else {
        setError(
          "Account created, but automatic login failed. Please try logging in."
        );
        navigate("/login", { replace: true });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <LoginSignupForm
      onSubmit={handleSubmit}
      isLoginPage={false}
      loading={loading}
      error={error}
    />
  );
}
