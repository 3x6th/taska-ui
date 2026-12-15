import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import "../styles.css";
import { addresses } from "./addresses";
import "./welcome.css";
import { WelcomePage } from "./WelcomePage";

/**
 * The landing's entry (TAS-611, vite.welcome.config.ts): no router, no query
 * client and no server. The built page already holds its markup and is
 * hydrated; a dev server's `#root` is empty and is drawn here.
 */
const root = document.getElementById("root")!;
const page = (
  <StrictMode>
    <WelcomePage {...addresses(import.meta.env)} />
  </StrictMode>
);

if (root.hasChildNodes()) hydrateRoot(root, page);
else createRoot(root).render(page);
