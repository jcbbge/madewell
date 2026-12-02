# Third-party notices

The bundled CLI includes `yaml` version 2.9.1, licensed under ISC. The product MCP adapter uses separately installed runtime dependencies with their own package license notices. This notice does not select a license for Made Well itself.

The macOS descriptor-relative safe reader loads separately installed `koffi`
version 3.4.0 and its matching optional native binary, licensed under MIT.
Copyright (C) 2026 Niels Martignène. Retain their distributed license notices
when copying a runtime with its dependencies.

## Brainstorm ordinary skills

The Brainstorm skill bodies and supporting assets are an unmodified snapshot of
`jcbbge/agent-core-public` revision `9addbffae9d600f40dd334ad97bb24c6b0a0c7b7`.
The upstream MIT copyright and license notice is included in
`brainstorm/LICENSE.agent-core`; `brainstorm/PROVENANCE.json` identifies original
file bytes. Runtime packaging omits evaluation scenarios and source review/design
documents; the retained runtime skill files are not edited or relicensed.

## Work, Discovery, Delivery and Landing ordinary skills

The fifteen `madewell-*` skill bodies, four Work references and Landing source reference under
`skills/method-library/` are an unmodified snapshot of `jcbbge/agent-core-public`.
`skills/method-library/PROVENANCE.json` records the exact published revision,
original paths, Git blobs, byte sizes and SHA-256 hashes. The upstream MIT
copyright and license notice is included as `skills/method-library/LICENSE.agent-core`.
Runtime packaging excludes the source evaluation cases and development material.
This pin is separate from, and does not refresh, the Brainstorm pin above.
Source-proposal wording inside the original instructions is retained unchanged;
publication and packaging are not complete behavioral or native-host acceptance.

## yaml

Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
