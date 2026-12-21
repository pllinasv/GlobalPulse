"use client";
import SearchDialog from "./SearchDialog";
import {
  useEffect,
  useState,
  createContext,
  useContext,
  type ReactNode,
  type FormEvent,
} from "react";
import { ArrowRight } from "lucide-react";
import BrandMark from "./BrandMark";
import "./platform.css";
export type Person = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
};
const Account = createContext<Person | null>(null);
export function useAccount() {
  return useContext(Account)!;
}

let refreshing: Promise<boolean> | null = null;
async function renew() {
  if (!refreshing)
    refreshing = fetch("/api/auth/refresh", { method: "POST" })
      .then((r) => r.ok)
      .finally(() => {
        refreshing = null;
      });
  return refreshing;
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const call = () =>
    fetch("/api/" + path, {
      method,
      headers: body
        ? { "Content-Type": "application/json", ...headers }
        : headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  let result = await call();
  if (
    result.status === 401 &&
    !["auth/login", "auth/logout", "auth/register"].includes(path)
  ) {
    if (await renew()) result = await call();
    else window.dispatchEvent(new Event("session-ended"));
  }
  if (!result.ok) {
    const message = (await result.json().catch(() => null))?.error?.message;
    throw Error(
      message ||
        (result.status >= 500
          ? "The GlobalPulse service is temporarily unavailable. Please try again shortly."
          : "The request could not be completed. Please check your details and try again."),
    );
  }
  return result.status === 204 ? (undefined as T) : result.json();
}

export default function Session({ children }: { children: ReactNode }) {
  const [account, set] = useState<Person | null>(null);
  const [waiting, busy] = useState(true);
  const [register, switchMode] = useState(false);
  const [error, warn] = useState("");
  useEffect(() => {
    let active = true;
    const expired = () => set(null);
    window.addEventListener("session-ended", expired);
    api<Person>("auth/me")
      .then((p) => {
        if (active) set(p);
      })
      .catch(() => {})
      .finally(() => {
        if (active) busy(false);
      });
    return () => {
      active = false;
      window.removeEventListener("session-ended", expired);
    };
  }, []);
  useEffect(() => {
    if (!account) return;
    const id = setInterval(
      () =>
        renew()
          .then((ok) => {
            if (!ok) set(null);
          })
          .catch(() => {}),
      12 * 60 * 1000,
    );
    return () => clearInterval(id);
  }, [account]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = form.get("email"),
      password = form.get("password");
    busy(true);
    warn("");
    try {
      if (register)
        await api("auth/register", "POST", {
          email,
          password,
          name: form.get("name"),
        });
      const { user } = await api<{ user: Person }>("auth/login", "POST", {
        email,
        password,
      });
      set(user);
    } catch (e) {
      warn(
        e instanceof TypeError
          ? "Couldn't reach the GlobalPulse service. Please try again in a moment."
          : e instanceof Error
            ? e.message
            : "Something went wrong. Please try again.",
      );
    } finally {
      busy(false);
    }
  }
  if (account)
    return (
      <Account.Provider value={account}>
        {children}
        <SearchDialog />
      </Account.Provider>
    );
  return (
    <main className="portal access">
      <div className="access-map" aria-hidden="true" />
      <form onSubmit={submit}>
        <div className="wordmark">
          <BrandMark size={30} /> GlobalPulse
        </div>
        <h1>{register ? "Create account" : "Sign in"}</h1>
        <p>
          Explore global health reports, compare sources and run simulations.
        </p>
        {register && (
          <label>
            Full name
            <input name="name" required maxLength={80} autoComplete="name" />
          </label>
        )}
        <label>
          Email
          <input type="email" name="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            minLength={register ? 10 : 1}
            maxLength={128}
            required
            autoComplete={register ? "new-password" : "current-password"}
          />
        </label>
        {register && <small>Use at least 10 characters.</small>}
        {error && (
          <p className="access-error" role="alert" aria-live="assertive">
            {error}
          </p>
        )}
        <button className="action" disabled={waiting}>
          {waiting ? "Connecting…" : register ? "Create account" : "Sign in"}{" "}
          <ArrowRight size={17} />
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            switchMode(!register);
            warn("");
          }}
        >
          {register ? "Back to sign in" : "Create an account"}
        </button>
      </form>
    </main>
  );
}
