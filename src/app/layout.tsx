import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/overpass";
import { Tick } from "./signs";
import "./globals.css";

export const metadata: Metadata = { title: "Conference Polls" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {process.env.TEST_SYSTEM === "true" && <div className="test"><span>Test system</span></div>}
        <header className="top">
          <div>
            <Tick framed />
            <div>
              <strong>Conference Polls</strong>
              <span>Blue Knights European Conference</span>
            </div>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
