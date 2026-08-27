import { signIn } from "@/auth";
import styles from "./sign-in.module.css";

export default function SignInPage() {
  return (
    <div className={styles.wrap}>
      <div className={styles.mark} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <g stroke="currentColor" strokeWidth="1.6">
            <line x1="12" y1="12" x2="12" y2="4" opacity="0.45" />
            <line x1="12" y1="12" x2="20" y2="12" opacity="0.45" />
            <line x1="12" y1="12" x2="12" y2="20" opacity="0.45" />
            <line x1="12" y1="12" x2="4" y2="12" opacity="0.45" />
          </g>
          <circle cx="12" cy="12" r="3" fill="currentColor" />
          <circle cx="12" cy="4" r="1.5" fill="currentColor" />
          <circle cx="20" cy="12" r="1.5" fill="currentColor" />
          <circle cx="12" cy="20" r="1.5" fill="currentColor" />
          <circle cx="4" cy="12" r="1.5" fill="currentColor" />
        </svg>
      </div>
      <h1 className={styles.title}>
        Itai<span className={styles.suffix}>.os</span>
      </h1>
      <p className={styles.sub}>Sign in with the owner&apos;s Google account to continue.</p>
      <form
        action={async () => {
          "use server";
          await signIn("google", { redirectTo: "/" });
        }}
      >
        <button type="submit" className={styles.btn}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.52 12.27c0-.85-.08-1.66-.22-2.45H12v4.63h6.47c-.28 1.5-1.13 2.77-2.4 3.62v3h3.88c2.27-2.09 3.57-5.17 3.57-8.8Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.96-1.07 7.95-2.9l-3.88-3c-1.08.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.26v3.1A12 12 0 0 0 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58v-3.1H1.26a12 12 0 0 0 0 10.78l4.01-3.1Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.76 0 3.34.6 4.58 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.69 1.26 6.61l4.01 3.1C6.22 6.86 8.87 4.75 12 4.75Z"
            />
          </svg>
          Continue with Google
        </button>
      </form>
    </div>
  );
}
