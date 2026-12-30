import { useState } from "react";
import { Link } from "react-router-dom";
import "../styles/login_signup.css";
import lahcengerLogo from "../assets/LahcengerLogo.png";

export default function LoginSignupForm({
  onSubmit,
  isLoginPage,
  loading = false,
  error = null,
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    await onSubmit(username.trim(), password);
  };

  return (
    <div className="container-center-sub height-filler bg-fb-blue min-width-300">
      <img src={lahcengerLogo} alt="Lahcenger Logo" id="top-logo" />
      <form onSubmit={handleSubmit} className="login-signup">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="Username"
          aria-label="Username"
          autoCapitalize="none"
          autoComplete="username"
          required
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          aria-label="Password"
          autoComplete={isLoginPage ? "current-password" : "new-password"}
          required
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={loading}>
          {loading ? "Please wait..." : isLoginPage ? "Login" : "Signup"}
        </button>
        <Link
          to={isLoginPage ? "/signup" : "/login"}
          className="redirect-login-signup"
        >
          {isLoginPage ? "Don't have an account" : "Already have an account"}
        </Link>
      </form>
    </div>
  );
}
