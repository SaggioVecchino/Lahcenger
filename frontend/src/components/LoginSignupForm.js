import { useState } from "react";
import { Link } from "react-router-dom";
import "../styles/login_signup.css";
import lahcengerLogo from "../assets/LahcengerLogo.png";
import { getPasswordStrength } from "../services/utils";

export default function LoginSignupForm({
  onSubmit,
  isLoginPage,
  loading = false,
  error = null,
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const passwordStrength = getPasswordStrength(password);
  const confirmTouched = confirmPassword.length > 0;
  const passwordsMatch = confirmTouched && password === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    await onSubmit(username.trim(), password, confirmPassword);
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
        {!isLoginPage && password && (
          <div
            className={`password-strength level-${passwordStrength.level}`}
          >
            <div className="password-strength-header">
              <span className="password-strength-title">Password strength</span>
              <span
                className="password-strength-label"
                aria-live="polite"
              >
                {passwordStrength.label}
              </span>
            </div>
            <div
              className="password-strength-bars"
              role="meter"
              aria-label="Password strength"
              aria-valuemin={0}
              aria-valuemax={passwordStrength.maxScore}
              aria-valuenow={passwordStrength.score}
              aria-valuetext={passwordStrength.label}
            >
              {Array.from({ length: passwordStrength.maxScore }).map(
                (_, index) => (
                  <span
                    key={index}
                    className={`password-strength-segment${
                      index < passwordStrength.score ? " filled" : ""
                    }`}
                  />
                )
              )}
            </div>
            <div className="password-strength-hint">
              8+ characters with upper &amp; lowercase, a number and a symbol.
            </div>
          </div>
        )}
        {!isLoginPage && (
          <>
            <input
              type="password"
              className={
                confirmTouched
                  ? passwordsMatch
                    ? "input-match"
                    : "input-mismatch"
                  : undefined
              }
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm password"
              aria-label="Confirm password"
              aria-invalid={confirmTouched && !passwordsMatch}
              autoComplete="new-password"
              required
            />
            {confirmTouched && (
              <p
                className={`password-match-status ${
                  passwordsMatch ? "match" : "mismatch"
                }`}
                role="status"
              >
                <span className="password-match-icon" aria-hidden="true">
                  {passwordsMatch ? "✓" : "✕"}
                </span>
                {passwordsMatch
                  ? "Passwords match"
                  : "Passwords do not match"}
              </p>
            )}
          </>
        )}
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
