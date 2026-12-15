import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { addresses } from "./addresses";
import { WelcomePage } from "./WelcomePage";

/** The page's markup, as `main.tsx` hydrates it: loaded by the build alone (scripts/prerenderRoot.ts). */
export const render = () =>
  renderToString(
    <StrictMode>
      <WelcomePage {...addresses(import.meta.env)} />
    </StrictMode>,
  );
