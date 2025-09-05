import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { CSSProperties, ReactNode } from "react";
import Script from "next/script";
import "./globals.css";
import SiteHeader from "./components/SiteHeader";
import SiteFooter from "./components/SiteFooter";
import { AuthProvider } from "./components/AuthContext";

// ---- Brand tokens (server-safe) ----
const BRAND = {
  name: "GPYou Network",
  short: "GPYou",
  domain: "gpynet.com",
  url: "https://gpynet.com",
  colors: {
    carbon: "#0B0C0E",
    slate: "#1F2428",
    smoke: "#F3F4F6",
    copper: "#B87333",
    copperAged: "#8D5524",
    bronzeDeep: "#5A361A",
    verdigris: "#2F6F6E",
    oxideMist: "#A7C7B7",
  },
} as const;

// ---- Fonts ----
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

// ---- Metadata / SEO ----
const SOCIAL = {
  default: "/social/og-20250826.png",
  square: "/social/og-square.png",
} as const;

export const metadata: Metadata = {
  metadataBase: new URL(BRAND.url),
  title: {
    default: `${BRAND.name} — Decentralized AI Marketplace. Share your GPU, earn GPY`,
    template: `%s — ${BRAND.short}`,
  },
  description: "A marketplace for open-source AI: Private API for builders, GPU providers earn GPY weekly.",
  applicationName: BRAND.name,
  keywords: ["GPYou", "AI API", "OpenAI compatible", "private AI", "decentralized GPU"],
  openGraph: {
    type: "website",
    siteName: BRAND.name,
    url: BRAND.url,
    title: `${BRAND.name} — Decentralized AI Marketplace. Share your GPU, earn GPY`,
    description: "A marketplace for open-source AI: Private API for builders, GPU providers earn GPY weekly.",
    images: [
      { url: SOCIAL.default, width: 1200, height: 630, alt: `${BRAND.name} preview` },
      { url: SOCIAL.square, width: 1080, height: 1080, alt: `${BRAND.name} preview (square)` },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `${BRAND.name} — Decentralized AI Marketplace. Share your GPU, earn GPY`,
    description: "A marketplace for open-source AI: Private API for builders, GPU providers earn GPY weekly.",
    images: [SOCIAL.default],
    creator: "@gpyounetwork",
    site: "@gpyounetwork",
  },
  icons: {
    icon: [
      { url: "/favicon.ico" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
  },
  robots: { index: true, follow: true },
  category: "technology",
  alternates: { canonical: BRAND.url },
};

// Prefer explicit theme colors for light/dark
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: BRAND.colors.carbon },
    { media: "(prefers-color-scheme: light)", color: BRAND.colors.smoke },
  ],
};

// ---- CSS custom properties on <body> ----
type RootCSSVars = CSSProperties & {
  "--c-carbon"?: string;
  "--c-slate"?: string;
  "--c-smoke"?: string;
  "--c-copper"?: string;
  "--c-copper-aged"?: string;
  "--c-bronze"?: string;
  "--c-verdigris"?: string;
  "--c-oxide"?: string;
  "--header-brand"?: string;
};

const rootStyle: RootCSSVars = {
  "--c-carbon": BRAND.colors.carbon,
  "--c-slate": BRAND.colors.slate,
  "--c-smoke": BRAND.colors.smoke,
  "--c-copper": BRAND.colors.copper,
  "--c-copper-aged": BRAND.colors.copperAged,
  "--c-bronze": BRAND.colors.bronzeDeep,
  "--c-verdigris": BRAND.colors.verdigris,
  "--c-oxide": BRAND.colors.oxideMist,
  "--header-brand": "white",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body
        style={rootStyle}
        className={[
          geistSans.variable,
          geistMono.variable,
          "antialiased",
          "bg-[var(--c-carbon)] text-neutral-100",
        ].join(" ")}
      >
        <AuthProvider>
          <SiteHeader />
          {children}
          <SiteFooter />
        </AuthProvider>

        <Script id="posthog" strategy="afterInteractive" dangerouslySetInnerHTML={{
          __html: `
            !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init Te Fs Os Re Ts Ms capture Ke calculateEventProperties js register register_once register_for_session unregister unregister_for_session Us getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSurveysLoaded onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey canRenderSurveyAsync identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty Ns Ds createPersonProfile zs Ps qs opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing is_capturing clear_opt_in_out_capturing As debug j Ls getPageViewId captureTraceFeedback captureTraceMetric".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
            posthog.init('phc_RbJxe1doET3I2OLAwU6EZsoxAtHDLGKkbWwv328xRdJ', {
              api_host: 'https://us.i.posthog.com',
              defaults: '2025-05-24',
              person_profiles: 'identified_only',
            });`,
        }} />
      </body>
    </html>
  );
}
