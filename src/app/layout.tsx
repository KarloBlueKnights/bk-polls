import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = { title: "Conference Polls" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {process.env.TEST_SYSTEM === "true" && <div className="test">Test system</div>}
        <div className="frame">
          <header className="banner">
            <span><img src="/badge.png" alt="" width={31} height={35} /></span>
            <div>
              <strong>Conference Polls</strong>
              <small>Blue Knights European Conference</small>
            </div>
          </header>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
