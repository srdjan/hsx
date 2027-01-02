// @light-fp adapter -- example app
import {
  formFields,
  hsxComponent,
  hsxPage,
  serveComponents,
} from "@srdjan/hsx";
import { createAssetHandler } from "@srdjan/hsx/assets";
import {
  HSX_STYLES_HREF,
  HSX_STYLES_PATH,
  hsxStyles,
} from "@srdjan/hsx-styles";
import { type Check, Field, type FieldState } from "./components.tsx";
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

const STRENGTH_TONES = ["danger", "danger", "info", "success"] as const;

function PasswordStrength(props: { level: number }) {
  return (
    <meter
      min={0}
      max={3}
      value={props.level}
      aria-label="Strength"
      tone={STRENGTH_TONES[props.level]}
      data-page-strength
    />
  );
}

function FormResult(props: { success: boolean; message: string }) {
  return (
    <div class="callout" tone={props.success ? "success" : "danger"}>
      <p>{props.message}</p>
    </div>
  );
}

const account = formFields({
  username: { required: true },
  email: { required: true },
  password: { required: true },
});

function UsernameField(props: FieldState) {
  return (
    <Field
      field={ids.usernameField}
      {...account.attrs.username}
      label="Username"
      type="text"
      placeholder="Choose a username"
      minLength={3}
      validate={ValidateUsername.bind()}
      trigger="blur changed delay:300ms"
      {...props}
    />
  );
}

function EmailField(props: FieldState) {
  return (
    <Field
      field={ids.emailField}
      {...account.attrs.email}
      label="Email"
      type="email"
      placeholder="you@example.com"
      validate={ValidateEmail.bind()}
      trigger="blur changed delay:300ms"
      {...props}
    />
  );
}

function PasswordField(props: FieldState) {
  return (
    <Field
      field={ids.passwordField}
      {...account.attrs.password}
      label="Password"
      type="password"
      placeholder="At least 8 characters"
      minLength={8}
      validate={ValidatePassword.bind()}
      trigger="input changed delay:200ms"
      {...props}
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

function errorMessage(check: Check) {
  return check.valid ? undefined : check.message;
}

type Submission = ReturnType<typeof account.review>;

function registration(submission?: Submission) {
  if (submission?.ok) {
    return <FormResult success message="Account created successfully!" />;
  }
  const feedback = submission?.error;
  return (
    <form
      id="registration"
      class="card stack"
      post={Register.bind()}
      target={ids.formResult}
      swap="innerHTML"
      statusSwap={{ "422": "target:#registration swap:outerHTML" }}
    >
      <UsernameField feedback={feedback?.fields.username} />
      <EmailField feedback={feedback?.fields.email} />
      <PasswordField feedback={feedback?.fields.password} />
      <button type="submit" variant="primary">Create Account</button>
      <div id="form-result" role="status">
        {feedback && (
          <FormResult
            success={false}
            message={feedback.unexpected
              ? "The form contained unexpected fields. Enter your password again."
              : "Correct the errors and enter your password again."}
          />
        )}
      </div>
    </form>
  );
}

const Register = hsxComponent("/register", {
  methods: ["POST"],
  async handler(req) {
    await new Promise((r) => setTimeout(r, 500));
    const submission = account.review(await req.formData(), {
      keep: ["username", "email"],
      check: {
        username: (value) => errorMessage(validateUsername(value)),
        email: (value) => errorMessage(validateEmail(value)),
        password: (value) => errorMessage(validatePassword(value)),
      },
    });
    return { submission, fragment: req.headers.get("HX-Request") === "true" };
  },
  headers: { Vary: "HX-Request" },
  status: ({ submission }) => submission.ok ? 200 : 422,
  render: ({ submission, fragment }) =>
    fragment
      ? registration(submission)
      : <Page.Component submission={submission} />,
});

// Page

const Page = hsxPage<{ submission?: Submission }>(({ submission }) => (
  <html lang="en">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>Form Validation - HSX Example</title>
      <link rel="stylesheet" href={HSX_STYLES_HREF} />
      <style>{FORM_VALIDATION_STYLES}</style>
    </head>
    <body>
      <div class="shell">
        <main class="center stack" data-width="narrow">
          <h1>Create Account</h1>
          {!submission?.ok && (
            <p>The form checks each field before you send it.</p>
          )}
          {registration(submission)}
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
  if (pathname === "/") return Page.render({});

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
