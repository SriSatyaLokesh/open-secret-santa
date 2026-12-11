import { StrictMode, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, Outlet, RouterProvider, ScrollRestoration, useLocation, useNavigationType } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { BackButton } from "./components/BackButton";
import { Card } from "@/components/ui/card";
import { Topbar } from "./components/Topbar";
import { Group } from "./pages/Group";
import { Groups } from "./pages/Groups";
import { Join } from "./pages/Join";
import { DevSignIn } from "./pages/DevSignIn";
import { Landing } from "./pages/Landing";
import { NewGroup } from "./pages/NewGroup";
import { Privacy } from "./pages/Privacy";
import Reveal from "./pages/Reveal";
import "./styles.css";

function Notice({ title }: { title: string }) {
  useEffect(() => { document.title = `${title} · Secret Santa`; }, [title]);
  return (
    <div className="app">
      <Topbar />
      <main id="main" tabIndex={-1} className="grid w-full max-w-[640px] mx-auto">
        <Card className="grid gap-4">
          <h1>{title}</h1>
          <p className="muted">The link may be old or mistyped.</p>
          {/* "/" sends signed-in people on to their groups */}
          <BackButton to="/" variant="default">Back to Secret Santa</BackButton>
        </Card>
      </main>
    </div>
  );
}

/** After a route change, focus moves to <main> so screen readers start at the new page. */
function Layout() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  // Group tabs, the Member | Admin switch and admin sections are routes, but switching keeps focus on the link.
  const page = pathname.replace(/^(\/g\/[^/]+)\/(card|giftee|game|admin(\/[^/]+)?)\/?$/, "$1");
  const prev = useRef(page);
  useEffect(() => {
    if (prev.current === page) return;
    prev.current = page;
    if (type !== "REPLACE") document.getElementById("main")?.focus({ preventScroll: true });
  }, [page]);
  return <><ScrollRestoration /><Outlet /></>;
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/start", element: <Landing /> },
      { path: "/privacy", element: <Privacy /> },
      // The Worker's /auth/dev only answers on a loopback host with DEV_LOGIN set; elsewhere this page doesn't exist.
      { path: "/dev-sign-in", element: ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ? <DevSignIn /> : <Notice title="This page isn't here." /> },
      { path: "/groups", element: <Groups /> },
      { path: "/groups/new", element: <NewGroup /> },
      { path: "/join/:code", element: <Join /> },
      { path: "/g/:id/reveal", element: <Reveal /> },
      { path: "/g/:id/admin/:section?", element: <Group admin /> },
      { path: "/g/:id/:tab?", element: <Group /> },
      { path: "*", element: <Notice title="This page isn't here." /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
