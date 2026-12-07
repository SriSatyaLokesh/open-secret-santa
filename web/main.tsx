import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, Outlet, RouterProvider, ScrollRestoration } from "react-router-dom";
import { Topbar } from "./components/Topbar";
import { Groups } from "./pages/Groups";
import { Join } from "./pages/Join";
import { Landing } from "./pages/Landing";
import { NewGroup } from "./pages/NewGroup";
import { Privacy } from "./pages/Privacy";
import Reveal from "./pages/Reveal";
import "./styles.css";

function Notice({ title }: { title: string }) {
  return (
    <main className="app">
      <Topbar />
      <section className="card errbox">
        <h1>{title}</h1>
        <Link className="btn btn--primary" to="/groups">Back to my groups</Link>
      </section>
    </main>
  );
}

const router = createBrowserRouter([
  {
    element: <><ScrollRestoration /><Outlet /></>,
    children: [
      { path: "/", element: <Landing /> },
      { path: "/privacy", element: <Privacy /> },
      { path: "/groups", element: <Groups /> },
      { path: "/groups/new", element: <NewGroup /> },
      { path: "/join/:code", element: <Join /> },
      // ponytail: Task 11 replaces this with the group page.
      { path: "/g/:id", element: <Notice title="You're in. The group page is coming soon." /> },
      { path: "/g/:id/reveal", element: <Reveal /> },
      { path: "*", element: <Notice title="This page isn't here." /> },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
