import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { membership, seededWorkspaces, sessionUser } from "../helpers/login";

// The screen contains the Server-Action forms, whose module reaches for `next/cache`,
// `next/navigation` and the server-only client. Replacing it is what lets the whole screen be
// rendered in a test at all; what the actions do is `__tests__/login/actions.test.ts`.
vi.mock("@/app/login/actions", () => ({
  enterMissionControl: vi.fn(),
  setWorkspaceEnabled: vi.fn(),
  // Step 1's SSO half runs this through `useActionState`, so the mock has to answer with a
  // `DiscoveryState`. What it answers is `sso-form.test.tsx`'s subject, not this file's.
  discoverDomain: vi.fn(() =>
    Promise.resolve({ status: "answered", ssoAvailable: false, message: "not asked here" }),
  ),
}));

const { LoginScreen } = await import("@/app/login/login-screen");

/**
 * The screen, whole — the integration test for #44's UI.
 *
 * Each of the three states is rendered as the route would render it, and what is asserted is
 * what somebody arriving at that state can actually see and do. Between them these are the
 * acceptance criteria's own path: sign in → see the three workspaces → toggle one → enter
 * mission control, minus the two steps only a browser and a live service can take.
 *
 * There were four states until
 * [#719](https://github.com/NobuData/ouroboros/issues/719): *choose a workspace* and *enable
 * organisations in it* were separate steps, because the second needed a workspace to fetch
 * with. `GET /api/v1/orgs` answers every workspace with its counts and switch state at once,
 * which is the mockup's own card, so the two collapsed into one.
 *
 * The screen is a Server Component and renders here with no provider and no router, because
 * it is a function from a state to markup. It is no longer *entirely* server-side —
 * `sign-in-button.tsx` is a client component, since #702 made beginning a sign-in a `POST`
 * whose answer the browser navigates to — but a client component renders under this suite
 * like any other function, and what that one does when pressed is
 * `__tests__/login/sign-in-button.test.tsx`.
 */


describe("the login screen, signed out", () => {
  /**
   * Render the screen as a visitor with no session sees it.
   *
   * @returns Testing Library's result.
   */
  function signedOut() {
    return render(
      <LoginScreen state={{ step: "sign-in" }} user={null} />,
    );
  }

  it("draws the brand half and the auth half", () => {
    signedOut();

    expect(screen.getByRole("region", { name: "Ouroboros" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Sign in to Ouroboros" })).toBeInTheDocument();
  });

  it("shows both of the mockup's steps, with only the first one live", () => {
    signedOut();

    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: "Choose where the loop runs" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue with GitHub/ })).toBeInTheDocument();
  });

  it("carries the brand lines and the trust row from the mockup", () => {
    signedOut();

    const brand = screen.getByRole("region", { name: "Ouroboros" });

    expect(within(brand).getByText("Point it at your backlog.")).toBeInTheDocument();
    expect(
      within(brand).getByText("It plans, codes, builds, reviews, and opens a draft pull request."),
    ).toBeInTheDocument();
    expect(within(brand).getByText("You watch the loop turn.")).toBeInTheDocument();
    expect(within(brand).queryByText("SOC 2 Type II")).not.toBeInTheDocument();
    expect(within(brand).getByText("Self-hostable")).toBeInTheDocument();
  });

  it("owns its scroll container, because the document is locked", () => {
    // globals.css locks html/body so the shell's pane is the only scrolling thing in the
    // product; a screen outside the shell inherits that lock and has to bring its own.
    const { container } = signedOut();

    expect(container.querySelector("main")).toHaveClass("login");
  });
});

describe("the login screen, choosing where the loop runs", () => {
  const SEEDED = seededWorkspaces();

  /**
   * Render the screen as somebody who has just signed in sees it.
   *
   * @returns Testing Library's result.
   */
  function choosing() {
    return render(
      <LoginScreen
        state={{ step: "choose", memberships: SEEDED, active: SEEDED[0], total: 3 }}
        user={sessionUser()}
      />,
    );
  }

  it("reports who signed in, and stops offering to sign them in again", () => {
    choosing();

    expect(screen.getByText("Ken Suenobu")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continue with GitHub/ })).not.toBeInTheDocument();
  });

  it("puts the mockup's three rows and their switches in front of them", () => {
    choosing();

    expect(screen.getByText("acme-robotics")).toBeInTheDocument();
    expect(screen.getByText("acme-labs")).toBeInTheDocument();
    expect(screen.getByText("kensuenobu")).toBeInTheDocument();
    expect(screen.getAllByRole("switch")).toHaveLength(3);
  });

  it("offers the way into the product, with a workspace already selected", () => {
    choosing();

    expect(screen.getByRole("button", { name: /Enter mission control/ })).toBeInTheDocument();
    expect(screen.getAllByRole("radio").filter((one) => (one as HTMLInputElement).checked))
      .toHaveLength(1);
  });
});

describe("the login screen, belonging nowhere", () => {
  it("explains rather than offering an empty list", () => {
    render(
      <LoginScreen state={{ step: "no-workspace", suggestion: null }} user={sessionUser()} />,
    );

    expect(screen.getByRole("heading", { name: "No workspace yet" })).toBeInTheDocument();
    expect(screen.queryAllByRole("switch")).toHaveLength(0);
  });
});

describe("what every state has in common", () => {
  /** One state per shape the screen can take, with the data each needs. */
  const STATES = [
    ["signed out", { step: "sign-in" }, null],
    [
      "choosing",
      { step: "choose", memberships: [membership()], active: membership(), total: 1 },
      sessionUser(),
    ],
    ["nowhere", { step: "no-workspace", suggestion: null }, sessionUser()],
  ] as const;

  it.each(STATES)("in the %s state, draws the brand and two cards", (_, state, user) => {
    const { container } = render(
      <LoginScreen state={state} user={user} />,
    );

    expect(screen.getByRole("region", { name: "Ouroboros" })).toBeInTheDocument();
    expect(container.querySelectorAll(".login__split .ou-card")).toHaveLength(2);
  });

  it.each(STATES)("in the %s state, names step 2 with its own heading", (_, state, user) => {
    render(<LoginScreen state={state} user={user} />);

    // Whatever step 2 is showing, the card is labelled by its heading — so a screen reader
    // moving by region hears which step it has landed in.
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
  });
});
