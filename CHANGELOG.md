# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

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
