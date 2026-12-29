import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { LegalPage } from "../../components/legal/legal-page";

export default component$(() => {
  return (
    <LegalPage
      title="Privacy Policy"
      lead="What Twyne stores, where it lives, and who can see it."
      updated="15 June 2026"
      toc={[
        { id: "local-first", label: "Local-first by default" },
        { id: "sign-in", label: "When you sign in" },
        { id: "authentication", label: "Authentication" },
        { id: "ai-providers", label: "AI providers & your API keys" },
        { id: "analytics", label: "Analytics" },
        { id: "publishing", label: "Publishing" },
        { id: "payments", label: "Payments" },
        { id: "controls", label: "Your controls" },
        { id: "security", label: "Security & retention" },
        { id: "third-party", label: "Third-party services" },
        { id: "changes", label: "Changes" },
        { id: "contact", label: "Contact" },
      ]}
    >
      <div class="doc-callout">
        <p>
          This policy explains how Twyne handles information when you use the
          writing desk, sync, hosted AI, publishing, analytics, and payments. It
          is written for clarity; if any feature says it will send data to a
          third party, the sections below explain when and why.
        </p>
      </div>

      <h2 id="local-first" class="doc-h2">
        Local-first by default
      </h2>
      <p class="doc-p">
        Twyne is designed to keep your writing on your own device. Your brief,
        folios, drafts, persona notes, and settings are stored in your browser's
        IndexedDB. If you never sign in, this data does not leave your machine
        through Twyne.
      </p>
      <p class="doc-p">
        Browser storage is controlled by the browser profile and device where
        you use Twyne. Clearing site data, using private browsing, resetting the
        app, or losing access to that device may remove local-only work, so you
        should export important folios or enable sync if you want a backup.
      </p>

      <h2 id="sign-in" class="doc-h2">
        When you sign in
      </h2>
      <p class="doc-p">
        Creating an account and signing in enables sync: your folios and related
        data are sent to our backend so you can access them on other devices. We
        store this data to provide the sync feature and associate it with your
        account identifier. You can delete it by deleting your account or
        clearing your synced data.
      </p>
      <p class="doc-p">
        Synced data may include your projects, briefs, folios, comments,
        citations, private writer context, language, appearance, model choices,
        research and persona settings, publishing state, timestamps, and other
        records needed to keep the writing workspace consistent across devices.
        We do not sell your synced writing or use it to train general-purpose AI
        models.
      </p>

      <p class="doc-p">
        Your own API keys, endpoint addresses, search credentials, and MCP
        connections remain on the device where you configured them. Preference
        sync does not copy those credentials to our backend or another device.
        The one exception is a World Labs key you add in the set: it is
        encrypted, kept with your account on our backend, and used only for the
        jobs you send from there. You can remove it in the set at any time, and
        it is deleted with your account.
      </p>

      <h2 id="authentication" class="doc-h2">
        Authentication
      </h2>
      <p class="doc-p">
        You sign in to Twyne with a Not Organic account. Not Organic verifies
        your identity and tells Twyne your account DID; we store the minimum
        identifiers needed to authenticate you and maintain your session. If you
        connect a PDS for publishing, that connection uses ATProto OAuth with
        your chosen provider.
      </p>
      <p class="doc-p">
        Authentication records may include your Not Organic DID and handle,
        display name, account id, session tokens, and — when you connect a PDS
        for publishing — your ATProto handle and OAuth tokens or token
        identifiers. These records are used for login, account security, sync,
        publishing, and support.
      </p>

      <h2 id="ai-providers" class="doc-h2">
        AI providers and your API keys
      </h2>
      <p class="doc-p">
        When you use AI features with your own key (BYOK), your key is stored
        locally in your browser. Remote AI requests, including your key and the
        text you send, pass through Twyne to the provider you chose. The relay
        does not store or log request bodies or keys. Local model requests
        connect directly from your device. Those requests, including the text
        you send for review, are processed by that third-party provider under
        their privacy policy. Apart from the World Labs key described above, we
        do not need your API key to be stored on our servers.
      </p>
      <p class="doc-p">
        When you have a view of a scene painted, World Labs receives what the
        docket shows before you send it: pictures made from your plan, a
        photograph if you brought one, and the words. The results are kept on
        your device.
      </p>
      <p class="doc-p">
        If you use hosted AI instead of BYOK, the prompt, relevant draft text,
        brief, selected persona, and AI response are processed through Twyne's
        backend and the configured model provider. Hosted AI requests may also
        be recorded as AI observability events so we can debug failures,
        evaluate output quality, and understand cost and latency. These events
        may include truncated prompt and response text.
      </p>
      <p class="doc-p">
        In the desktop app, local model features may run through a loopback
        service on your own computer when available. In that mode, the local
        model provider is managed by the desktop shell and does not require a
        cloud API key.
      </p>

      <h2 id="analytics" class="doc-h2">
        Analytics
      </h2>
      <p class="doc-p">
        We may use PostHog or similar product analytics to understand how Twyne
        is used, roll out feature flags, find errors, measure performance, and
        improve the product. Analytics may collect page views, feature usage,
        device and browser information, approximate location derived from
        network data, account identifiers for signed-in users, and event
        properties.
      </p>
      <p class="doc-p">
        Twyne does not use product analytics to sell your writing. Some AI
        observability events may include prompt and output text as described
        above; ordinary page and feature events should not require draft
        contents. You can limit analytics through browser settings, content
        blockers, or any controls provided in the app.
      </p>

      <h2 id="publishing" class="doc-h2">
        Publishing
      </h2>
      <p class="doc-p">
        If you choose to publish a draft (for example to your ATProto / Bluesky
        PDS), that content becomes available according to the network you
        publish to. Published content may be cached or indexed by third parties
        even after you remove it.
      </p>
      <p class="doc-p">
        For internal reading links or public share views, Twyne stores the
        published state and the content needed to render the shared view until
        you unpublish or delete it. Anyone with access to a public link may copy
        or redistribute what they can read.
      </p>

      <h2 id="payments" class="doc-h2">
        Payments
      </h2>
      <p class="doc-p">
        If paid plans are available and you subscribe, checkout and payment
        processing are handled through Not Organic checkout, with Paddle as the
        payment processor. Twyne sends the information needed to create
        checkout, such as your account identifier, product id, and, when
        available, email address. We store subscription status, product
        identifiers, payment-provider customer and subscription ids, current
        period information, and related webhook data needed to grant or revoke
        paid features.
      </p>

      <h2 id="controls" class="doc-h2">
        Your controls
      </h2>
      <ul class="doc-ul">
        <li>
          Export any folio (Markdown, HTML, text, or a .twyne.json backup).
        </li>
        <li>Clear local data from your browser at any time.</li>
        <li>Delete your account and synced data if you signed in.</li>
        <li>Remove saved AI providers and API keys from Settings.</li>
        <li>Unpublish shared or ATProto-published content where supported.</li>
        <li>Use Twyne entirely offline and local-only by not signing in.</li>
      </ul>

      <h2 id="security" class="doc-h2">
        Security and retention
      </h2>
      <p class="doc-p">
        We use reasonable technical and organizational measures to protect the
        data Twyne stores, including provider-managed infrastructure, access
        controls, and webhook signature verification for payment events. No
        system can be guaranteed perfectly secure. You are responsible for
        securing your own device, browser profile, account credentials, and
        third-party API keys.
      </p>
      <p class="doc-p">
        We keep account, sync, subscription, and operational records for as long
        as needed to provide Twyne, meet legal or security obligations, resolve
        disputes, and maintain backups. Local-only browser data remains on your
        device until you delete it or your browser removes it.
      </p>

      <h2 id="third-party" class="doc-h2">
        Third-party services
      </h2>
      <p class="doc-p">
        Twyne relies on third-party services for infrastructure, authentication,
        AI providers, ATProto publishing, analytics, and payments. Those
        services process information under their own terms and privacy policies
        when you use the related feature. Examples include Convex and Better
        Auth for backend/auth flows, AI providers such as Anthropic, OpenAI,
        Google, Rivet, World Labs, or OpenAI-compatible providers, PostHog for
        analytics and feature flags, ATProto services for PDS publishing, Not
        Organic for sign-in, the product checkout and wallet, and Paddle for
        payment processing.
      </p>

      <h2 id="changes" class="doc-h2">
        Changes
      </h2>
      <p class="doc-p">
        We may update this policy from time to time; the "last updated" date
        above reflects the latest revision. If a change materially affects how
        we handle your data, we will take reasonable steps to make the change
        visible in the product or on this page.
      </p>

      <h2 id="contact" class="doc-h2">
        Contact
      </h2>
      <p class="doc-p">
        Questions about privacy can be sent to{" "}
        <a href="mailto:support@twyne.love">support@twyne.love</a>.
      </p>
    </LegalPage>
  );
});

export const head: DocumentHead = {
  title: "Privacy Policy · Twyne",
  meta: [
    {
      name: "description",
      content:
        "Twyne's Privacy Policy: local-first storage, what syncs when you sign in, bring-your-own-key AI, analytics, and your data controls.",
    },
  ],
};
