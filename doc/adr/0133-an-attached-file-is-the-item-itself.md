# 133. An attached file is the item itself, its bytes kept under the item's id

- **Status:** accepted, 2026-12-28
- **Supersedes:** [28](0028-attachments-are-files-on-the-sync-server-by-hash.md)
  and [56](0056-detaching-deletes-an-attachment-no-other-item-links.md); in
  [72](0072-an-attached-file-is-a-child-item.md), that the child's title is a
  link, that deleting it leaves the file, and `outline detach` and
  `outline lift-attachments`; in
  [91](0091-an-attachments-size-comes-from-the-server-and-is-shown-read-only.md),
  the list by hash and `outline file HASH PATH`; in
  [132](0132-a-client-reaches-the-parts-of-the-outline-its-row-links.md), that
  a limited client gets the files its items link
- **Applies to:** `src/nodeTypes.ts`, `src/fileItems.ts`, `src/deviceFiles.ts`,
  `src/goneFiles.ts`, `src/oldAttachments.ts`, `server/files.ts`,
  `server/store.ts`, `server/app.ts`, `outline attach`, `outline file` and
  `outline rm`

## Context

An attachment was an item whose title linked a stored file by its SHA-256, and
the file lived apart from it. Two items could link one file, so deleting an
item left the file behind, and removing a file needed a command that searched
every other item for its hash. `outline attach` uploaded first, so an item the
server then refused left its file on the server. A client that knew a hash could
read the file by writing that hash into an item of its own.

## Decision

**A file is an item of type `file`, and its text is the file's name.** The
outline holds no hash and no link. The ending of the name says whether the row
shows a picture, a player or a name, so a pasted picture is named `pasted.png`.

**The server keeps the bytes under the item's id**, one row per item, written
once. The item syncs first and its bytes follow: the server takes bytes only for
a live file item it holds and the client may write. Without its bytes a row says
`waiting to upload` on the device that holds them and `no file` where neither the
server nor the device has any.

**Deleting the item deletes the file.** The server marks the bytes when the
delete arrives and drops them 30 days later. An undo in that time brings the item
back with its file. The type matters only for the upload: an item that stops
being a file keeps its bytes until it is deleted.

**No edit takes an item's file away.** Backspace and Delete join no row with a
file, and between a file and a blank row the blank one goes. Quote and Query are
not offered on a file, and `outline edit` refuses a line that names another
item's file.

**A copy of a file item has a file of its own.** A duplicate, a paste, a
captured template, an import and an item moved into or out of a private one get
a copy of the bytes, from the device when it holds them and from the server
otherwise. Written as text a file is `[glitch.png](file:<item id>)`, and reading
that line makes a new item with a copy of those bytes. Attaching one file twice
stores it twice.

**Inside a private item the server goes by the private item**, as it cannot see
the ones inside. A device with the key tells it which files are gone, with
`DELETE /files/<item id>`, which no other file takes. A limited client gets none
of these files.

**A limited client gets the files of the items it reaches**, and no others.

**In the CLI `outline attach` saves the child first** and removes it again when
the upload fails. `outline file ITEM [PATH]` saves a file, and `outline rm`
removes an attachment.

**Migration 5 turns the links into file items.** A title that is a link becomes a
file item named by its label. A link in a note or inside a longer title becomes a
file child, with an id worked out from the item and the hash, so that the server
and every device make the same one. The server copies the bytes and drops the old
table with every file no item held. A device with the key does the same inside a
private item, from the bytes it holds.

## Options considered

**Keep the store by hash and count the links to each file.** Rejected: the
server cannot read the links inside a private item, and a file with two items has
no item whose deletion deletes it.

**Upload first, then save the item.** Rejected: that is what left files behind
when the save was refused.

**Delete the bytes with the item at once.** Rejected: an undo, or a paste after a
cut, needs them.

## Consequences

- A stored file is held by one item. Twins use the space twice.
- A file inside a private item whose bytes no device with the key holds is lost
  at the migration.
- An export holds a file's name and not its bytes. An import finds a file the
  server still holds, which for a deleted item is 30 days. An export made before
  this record finds its files by their hash.
- A copy of a file whose bytes still wait on another device finds nothing and
  says `no file`.
- A picture renamed without its ending shows as a plain file until the ending is
  back.
- The bytes of a file inside a private item are not sealed on the server.
