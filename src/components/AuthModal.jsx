import React, { useState, useEffect } from "react";
import {
  X,
  Scissors,
  ArrowRight,
  Loader2,
  Mail,
  CheckCircle2,
} from "lucide-react";
import {
  api,
  supabase,
  managedAuth,
  currentAccount,
  authProviders,
} from "../client.js";

export default function AuthModal({ mode, setMode, close, done }) {
  const [googleEnabled, setGoogleEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    authProviders()
      .then((p) => {
        if (active) setGoogleEnabled(p.google);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const register = mode === "register",
    forgot = mode === "forgot",
    recovery = mode === "recovery";
  const changeMode = (value) => {
    setMode(value);
    setError("");
    setMessage("");
    setPassword("");
  };
  async function submit(e) {
    e.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    try {
      if (!managedAuth) {
        done(
          await api(`/api/auth/${mode}`, {
            method: "POST",
            body: JSON.stringify({ email, password }),
          }),
        );
        return;
      }
      if (forgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${location.origin}/?auth=recovery`,
        });
        if (error) throw error;
        setMessage(
          "If this email has an account, a reset link is on its way. Open it in this browser.",
        );
        return;
      }
      if (recovery) {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        done(await currentAccount());
        return;
      }
      if (register) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${location.origin}/?auth=confirm` },
        });
        if (error) throw error;
        if (!data.session) {
          setMessage(
            "Check your inbox to confirm your email, then return here to sign in. Open the confirmation link in this browser.",
          );
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }
      done(await currentAccount());
    } catch (e) {
      setError(e.message || "Sign-in failed. Please try again.");
    } finally {
      setPending(false);
    }
  }
  async function google() {
    setPending(true);
    setError("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${location.origin}/?auth=callback` },
      });
      if (error) throw error;
    } catch (e) {
      setError(e.message);
      setPending(false);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) close();
      }}
    >
      <section
        className="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
      >
        <button
          className="modal-close icon-button"
          disabled={pending}
          aria-label="Close"
          onClick={close}
        >
          <X size={20} />
        </button>
        <div className="brand-mark">
          <Scissors size={25} />
        </div>
        <h2 id="auth-title">
          {forgot
            ? "Let’s get you back in."
            : recovery
              ? "A fresh password."
              : register
                ? "Your next chapter starts here."
                : "Good to see you again."}
        </h2>
        <p>
          {forgot
            ? "We’ll send a secure password reset link."
            : recovery
              ? "Choose a unique password with at least 12 characters."
              : register
                ? "Create your private creator workspace."
                : "Sign in to your ClipForge workspace."}
        </p>
        {managedAuth && !forgot && !recovery && (
          <>
            <button
              className="google-signin"
              disabled={pending || !googleEnabled}
              onClick={google}
            >
              <span>G</span>
              {googleEnabled
                ? "Continue with Google"
                : "Google sign-in coming soon"}
            </button>
            <div className="auth-divider">
              <span />
              or use email
              <span />
            </div>
          </>
        )}
        {message ? (
          <div className="auth-message" role="status">
            <CheckCircle2 size={24} />
            <p>{message}</p>
            <button className="secondary" onClick={() => changeMode("login")}>
              Back to sign in
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            {!recovery && (
              <label>
                Email
                <input
                  autoFocus
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
            )}
            {!forgot && (
              <label>
                {recovery ? "New password" : "Password"}
                <input
                  autoFocus={recovery}
                  type="password"
                  autoComplete={
                    register || recovery ? "new-password" : "current-password"
                  }
                  required
                  minLength={register || recovery ? 12 : 1}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}
            {(register || recovery) && (
              <small>At least 12 characters. Use a unique password.</small>
            )}
            {managedAuth && !register && !forgot && !recovery && (
              <button
                type="button"
                className="forgot-password"
                onClick={() => changeMode("forgot")}
              >
                Forgot password?
              </button>
            )}
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary full" disabled={pending}>
              {pending ? (
                <Loader2 size={17} className="spin" />
              ) : forgot ? (
                "Send reset link"
              ) : recovery ? (
                "Save new password"
              ) : register ? (
                "Create workspace"
              ) : (
                "Sign in"
              )}
              <ArrowRight size={16} />
            </button>
          </form>
        )}
        {error && message && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        {!recovery && !message && (
          <p className="switch-auth">
            {forgot
              ? "Remember your password?"
              : register
                ? "Already have an account?"
                : "New to ClipForge?"}{" "}
            <button
              disabled={pending}
              onClick={() =>
                changeMode(register || forgot ? "login" : "register")
              }
            >
              {register || forgot ? "Sign in" : "Create a workspace"}
            </button>
          </p>
        )}
        <small className="auth-note">
          {managedAuth
            ? "Your sign-in is secured by Supabase. We never store your Google password."
            : "Local development account. Cloud sign-in becomes available after Supabase is connected."}
        </small>
      </section>
    </div>
  );
}
