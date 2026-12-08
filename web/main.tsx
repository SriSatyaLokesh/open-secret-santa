import { StrictMode, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, Outlet, RouterProvider, ScrollRestoration, useLocation } from "react-router-dom";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Topbar } from "./components/Topbar";
import { Group } from "./pages/Group";
import { Groups } from "./pages/Groups";
import { Join } from "./pages/Join";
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
      <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0">
        <Alert variant="error">
          <h1>{title}</h1>
          <Button asChild><Link to="/groups">Back to my groups</Link></Button>
        </Alert>
      </main>
    </div>
  );
}

/** After a route change, focus moves to <main> so screen readers start at the new page. */
function Layout() {
  const { pathname } = useLocation();
  const prev = useRef(pathname);
  useEffect(() => {
    if (prev.current === pathname) return;
    prev.current = pathname;
    document.getElementById("main")?.focus();
  }, [pathname]);
  return <><ScrollRestoration /><Outlet /></>;
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/privacy", element: <Privacy /> },
      { path: "/groups", element: <Groups /> },
      { path: "/groups/new", element: <NewGroup /> },
      { path: "/join/:code", element: <Join /> },
      { path: "/g/:id/reveal", element: <Reveal /> },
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
