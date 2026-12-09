# Publishing from Twyne

Twyne offers three separate ways to make a folio public. Choose the one that
matches where you want the finished piece to live.

## 1. Publish on Twyne

Use this for the quickest public link hosted by Twyne.

1. Open the folio you want to publish.
2. Open the **File** menu in the editor toolbar, then open **Share**.
3. Press **Publish now**.
4. Copy the resulting link or open the public reading view.

Anyone with that link can read the piece but cannot edit it. Press
**Unpublish** in the same panel to take the Twyne-hosted page down. This option
requires signing in to Twyne with Not Organic. A regular writer publishes a shareable post under their claimed
writer handle. A Twyne blog administrator publishes to the main `/blog` feed;
non-administrators cannot publish to that feed.

## 2. Publish to your ATProto PDS (Bluesky)

Use this when your own ATProto repository should be the source of truth.

1. Open the folio, then **File** > **Share**.
2. In **Your own repo**, enter your handle and press **Connect PDS**. Approve
   on your PDS's own page; Twyne never sees the password. This is a
   publishing connection only; your Twyne sign-in stays Not Organic.
3. Back in **Your own repo**, press **Publish to your PDS**.
4. Copy the record URI, open its reading view, or inspect the ATProto record.

Twyne creates or reuses a `site.standard.publication` record and files the
folio as a `site.standard.document` with its Markdown content. **Re-publish
(update)** updates the same PDS document record; **Unpublish from PDS** deletes
that document from your PDS. Twyne keeps the record key locally only so it can
update or remove the correct record later.

The **Your own repo** section is at the bottom of the Share dialog. Until a PDS
is connected it shows only the handle field and **Connect PDS**.

### Using a Not Organic PDS account

Not Organic accounts live on `https://pds.notorganic.info`, with handles such
as `yourname.pds.notorganic.info`. Enter that handle in step 2 above;
the same account you sign in to Twyne with is then the repository you publish
into.

Known limitation: Twyne requests the `include:site.standard.authFull`
permission set. As of 2026-09-23, `pds.notorganic.info` (PDS 0.4.219) lists
only `atproto` and the `transition:*` scopes. If approval fails with a scope
error, the fix is for Twyne to fall back to `atproto transition:generic` on
servers that don't list permission sets.

To check a publish independently, list the document records in your repo:

```sh
curl "https://pds.notorganic.info/xrpc/com.atproto.repo.listRecords?repo=<your-handle>&collection=site.standard.document"
```

## 3. Publish to an existing Micropub site

Use this only if you already operate a site with a Micropub endpoint.

1. Open **File** > **Share** and find the Micropub section.
2. Enter your HTTPS Micropub endpoint and an access token.
3. Publish the folio.

Twyne sends the title and article HTML to that endpoint as a published
Micropub entry. The access token is used for that request and is not retained
by Twyne.

## Relationship to Keating

Twyne's PDS publishing uses the same Standard.site document format that
Keating reads, but it creates or reuses the writer's _Twyne_ publication. It
does not automatically add a post to Keating's configured publication. To put
the same work in Keating, create or update a `site.standard.document` in the
ATProto repository configured for Keating, point its `site` field at Keating's
`site.standard.publication` record, and use a path such as `/blog/my-post`.
See the Keating guide for the one-time publication setup and its environment
configuration.

## House style and editorial release

Open **File → Publication desk & book packages** in the web editor. Signed-in writers can save required terms and banned phrases, one per line, and select a reading theme for their public writer page and articles. House checks include the title and manuscript and ignore capitalization.

Under **House style feedback**, select a release term or an inherited charter standard, then choose **Check selected rule**. Extraction looks for a passage in the selected manuscript. System One assesses the rule’s wording and, when there is a supporting quote, how it applies there. On long manuscripts the desk labels feedback that covers a sample. To explore terminology, choose **Explore terminology**. You can add a suggested term to the form, edit it, and choose **Save house style** when you want it to apply to releases. The feedback uses your extraction and judgement settings.

To release a reviewed piece, claim a writer handle in Settings. Select the folio in the publication desk, enter the handles of a separate editor and publisher, and submit. Each person opens their own publication desk to see the assignment. The editor reads the submitted revision and approves it or requests changes with a note. Resubmitting replaces the snapshot and clears approval. The publisher reads the approved revision and publishes it. The server checks the current House rules again before making the article public.

### Preview bulk edits in the annotated galley

From the publication desk, choose **Explore House style layouts** to open the [annotated galley](https://twyne.love/house/publication/?__variant=annotated-galley). The sample manuscript *River survey* has 48 corrections across ten rules and eight sections.

1. Open a numbered footnote to inspect a correction. Choose **Review rules in bulk** in the proof queue to work across passages and rules.
2. Choose a rule and edit its replacement. Use **Choose rules for this batch** to include other rules. Uncheck any passages that should keep the original wording.
3. Switch between **Show edits** for the marked changes and **Clean copy** for the full paragraphs.
4. Choose **Save wording only** to remember the replacement for this sample in this browser. Choose **Apply** or **Save & apply** to update the checked passages. **Undo batch** reopens the corrections from the most recent batch.

The galley uses its own sample text and rules. To check a manuscript you intend to release, use the House style controls in the publication desk.

## Book packages

Choose a manuscript and enter the author and synopsis. The agent kit contains the Word manuscript, synopsis and your query letter. The KDP package contains a print PDF, EPUB, editable full-wrap cover guide and publication details. The paperback preset uses black ink on cream paper, 5.5 × 8.5 inch trim and a no-bleed interior. Finish the cover, upload the files and proof them in KDP. Both downloads work locally.

Request VoxQ reader testing from the publication desk. Request a custom domain from the domain settings on your account.
