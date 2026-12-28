// @light-fp adapter -- example app
import { hsxComponent, hsxPage, serveComponents } from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import { HSX_STYLES_PATH, hsxStyles } from "@srdjan/hsx-styles";
import { type Check, Field } from "./components.tsx";
import { ids } from "./ids.ts";

// Simulated taken usernames and emails
const takenUsernames = ["admin", "user", "john", "jane"];
const takenEmails = ["admin@example.com", "user@example.com"];

const FORM_VALIDATION_STYLES = `
  [data-page-field] p {
    min-block-size: var(--space-6);
  }

  [data-page-strength] {
    --color-primary-1: var(--tone-fg);
  }
`;

const STRENGTH_TONES = ["danger", "danger", "info", "success"];

function PasswordStrength(props: { level: number }) {
  return (
    <meter
      min={0}
      max={3}
      value={props.level}
      aria-label="Strength"
      data-tone={STRENGTH_TONES[props.level]}
      data-page-strength
    />
  );
}

function FormResult(props: { success: boolean; message: string }) {
  return (
    <div class="callout" data-tone={props.success ? "success" : "danger"}>
      <p>{props.message}</p>
    </div>
  );
}

function UsernameField(props: { check?: Check }) {
  return (
    <Field
      field={ids.usernameField}
      name="username"
      label="Username"
      type="text"
      placeholder="Choose a username"
      minLength={3}
      validate={ValidateUsername.bind()}
      trigger="blur changed delay:300ms"
      check={props.check}
    />
  );
}

function EmailField(props: { check?: Check }) {
  return (
    <Field
      field={ids.emailField}
      name="email"
      label="Email"
      type="email"
      placeholder="you@example.com"
      validate={ValidateEmail.bind()}
      trigger="blur changed delay:300ms"
      check={props.check}
    />
  );
}

function PasswordField(props: { check?: Check }) {
  return (
    <Field
      field={ids.passwordField}
      name="password"
      label="Password"
      type="password"
      placeholder="At least 8 characters"
      minLength={8}
      validate={ValidatePassword.bind()}
      trigger="keyup changed delay:200ms"
      check={props.check}
    >
      {props.check && <PasswordStrength level={props.check.strength ?? 0} />}
    </Field>
  );
}

// Validation helpers
function validateUsername(
  username: string,
): { valid: boolean; message: string; strength?: number } {
  if (!username) return { valid: false, message: "Username is required" };
  if (username.length < 3) {
    return { valid: false, message: "Username must be at least 3 characters" };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(username)) {
    return { valid: false, message: "Only letters, numbers, and underscores" };
  }
  if (takenUsernames.includes(username.toLowerCase())) {
    return { valid: false, message: "Username is already taken" };
  }
  return { valid: true, message: "Username is available" };
}

function validateEmail(email: string): { valid: boolean; message: string } {
  if (!email) return { valid: false, message: "Email is required" };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, message: "Please enter a valid email" };
  }
  if (takenEmails.includes(email.toLowerCase())) {
    return { valid: false, message: "Email is already registered" };
  }
  return { valid: true, message: "Email looks good" };
}

function validatePassword(
  password: string,
): { valid: boolean; message: string; strength: number } {
  if (!password) {
    return { valid: false, message: "Password is required", strength: 0 };
  }
  if (password.length < 8) {
    return {
      valid: false,
      message: "At least 8 characters required",
      strength: 1,
    };
  }
  let strength = 1;
  if (password.length >= 12) strength++;
  if (
    /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password)
  ) strength++;
  const msg = strength === 1
    ? "Weak password"
    : strength === 2
    ? "Good password"
    : "Strong password";
  return { valid: true, message: msg, strength };
}

// HSX Components

const ValidateUsername = hsxComponent("/validate/username", {
  methods: ["POST"],
  async handler(req) {
    await new Promise((r) => setTimeout(r, 100));
    const form = await req.formData();
    const result = validateUsername(String(form.get("username") ?? ""));
    return result;
  },
  render: (result) => <UsernameField check={result} />,
});

const ValidateEmail = hsxComponent("/validate/email", {
  methods: ["POST"],
  async handler(req) {
    await new Promise((r) => setTimeout(r, 100));
    const form = await req.formData();
    const result = validateEmail(String(form.get("email") ?? ""));
    return result;
  },
  render: (result) => <EmailField check={result} />,
});

const ValidatePassword = hsxComponent("/validate/password", {
  methods: ["POST"],
  handler(req) {
    const form = req.formData();
    return Promise.resolve(form).then((f) => {
      const result = validatePassword(String(f.get("password") ?? ""));
      return result;
    });
  },
  render: (result) => <PasswordField check={result} />,
});

const Register = hsxComponent("/register", {
  methods: ["POST"],
  async handler(req) {
    await new Promise((r) => setTimeout(r, 500));
    const form = await req.formData();
    const u = validateUsername(String(form.get("username") ?? ""));
    const e = validateEmail(String(form.get("email") ?? ""));
    const p = validatePassword(String(form.get("password") ?? ""));
    const success = u.valid && e.valid && p.valid;
    return {
      success,
      message: success
        ? "Account created successfully!"
        : "Please fix the errors above",
    };
  },
  render: ({ success, message }) => (
    <FormResult success={success} message={message} />
  ),
});

// Page

const Page = hsxPage(() => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Form Validation - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_PATH} />
      <style>{FORM_VALIDATION_STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Create Account</h1>
          <p>Real-time validation as you type</p>
          <form
            class="card stack"
            post={Register.bind()}
            target={ids.formResult}
            swap="innerHTML"
          >
            <UsernameField />
            <EmailField />
            <PasswordField />
            <button type="submit" data-variant="primary">Create Account</button>
            <div id="form-result" role="status"></div>
          </form>
        </main>
      </div>
    </body>
  </html>
));

// Server

const serveAssets = createAssetHandler({ [HSX_STYLES_PATH]: hsxStyles });

export const handler = (req: Request): Response | Promise<Response> => {
  const url = new URL(req.url);
  const { pathname } = url;

  if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
  if (pathname === "/") return Page.render();

  const components = [
    ValidateUsername,
    ValidateEmail,
    ValidatePassword,
    Register,
  ];
  return serveAssets(req) ??
    serveComponents(components, req) ??
    new Response("Not found", { status: 404 });
};

if (import.meta.main) Deno.serve({ automaticCompression: true }, handler);
