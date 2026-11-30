# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.1] - 2026-11-30

### Fixed

- Automatic ID generation keeps working after the open file is renamed or moved.
- With the **After typing stops** and **On file save** triggers, the cursor is no
  longer pushed behind the new ID when it follows a trailing space.
- Long editing sessions on the same line no longer stop later tasks from receiving IDs.
- Renaming a file right after editing it no longer leaves the ID index with a pending
  update or indexes a file that is no longer Markdown.
- Vault preview, duplicate check and vault generation read unsaved changes in open
  editors, skip and report unreadable files, and keep the app responsive in large vaults.
- Vault generation no longer writes IDs into another file opened in the same tab while
  it is running.
- The initial indexing stops when the plugin is disabled.

## [1.0.0] - 2026-11-30

### Added

- Automatic `🆔` ID generation for locally edited tasks, with three triggers:
  on leaving the task line (default), after typing stops, and on file save.
- Cryptographically random IDs (`a-z0-9`, configurable length) with a vault-wide
  collision check.
- Filters: required tag, included and excluded folders, completed tasks.
- Commands: generate ID for the current line, generate missing IDs in the current
  file or in the vault (with confirmation), read-only vault preview, duplicate check.
- Settings tab with an About section and a Ko-fi support link.
