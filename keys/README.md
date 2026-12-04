# Release signing

Release artifacts are signed with a dedicated **SSH Ed25519** key. The signature
covers `SHA256SUMS`, so it covers both archives; the same key signs the git tag.

- **Identity:** `release@digitalcharsheets`
- **Private key:** `../.secrets/dcs-release-signing` (mode `0600`, passphrase,
  outside git; never commit or print it)
- **Public key:** `keys/release-signing.pub`
- **Verification file:** `keys/allowed_signers`

The key is not used for GitHub authentication or server access. Add the public
key to the GitHub account as a **Signing Key** (not an authentication key) so
the tag gets the `Verified` badge.

## Generate once

```bash
bash scripts/release-key.sh
```

The script asks for a passphrase, writes the private key to
`../.secrets/dcs-release-signing`, and fills `keys/release-signing.pub` plus
`keys/allowed_signers`. Commit the two public files in `keys/`; keep the private
key out of git.

## Sign a release

```bash
DCS_RELEASE_SIGNING_KEY=../.secrets/dcs-release-signing \
DCS_RELEASE_SIGNER=release@digitalcharsheets \
npm run release
```

`npm run release` writes `SHA256SUMS.sig` next to `SHA256SUMS` (and verifies it
against `keys/allowed_signers`). Sign the tag with the same key:

```bash
git -c gpg.format=ssh \
    -c user.signingkey=../.secrets/dcs-release-signing \
    tag -s v0.33.0 -m "0.33.0"
```

## CI release workflow

`.github/workflows/release.yml` builds and signs a tag release. It needs a
private key without a passphrase in the repository secret
`DCS_RELEASE_SIGNING_KEY`; the matching public key must be in
`keys/allowed_signers`. Keep the manual key above for owner-signed releases.

```bash
# once: separate CI key (no passphrase — Actions cannot type one)
ssh-keygen -t ed25519 -N "" -C "release-ci@digitalcharsheets" \
  -f ../.secrets/dcs-release-signing-ci
printf 'release@digitalcharsheets %s\n' \
  "$(cat ../.secrets/dcs-release-signing-ci.pub)" >> keys/allowed_signers
gh secret set DCS_RELEASE_SIGNING_KEY \
  < ../.secrets/dcs-release-signing-ci
```

Commit `keys/allowed_signers`. The workflow fails if the secret is missing, so
an unsigned release cannot be published by accident. Rotate the CI key on
compromise; the owner key stays the source of truth for manual verification.

The repository secret `DCS_RELEASE_SIGNING_KEY` is set (2026-12-05); the CI
public key is the second line of `keys/allowed_signers`
(`SHA256:DtLgQFjwFNojchpHnt09UHx/wCkbuitbrSivrt0d2TQ`). The next `v*` tag is the
end-to-end check of `.github/workflows/release.yml`.

## Verify

From the directory with the archives, `SHA256SUMS` and `SHA256SUMS.sig`:

```bash
sha256sum -c SHA256SUMS
ssh-keygen -Y verify -f keys/allowed_signers \
  -I release@digitalcharsheets -n file \
  -s SHA256SUMS.sig < SHA256SUMS
```

Verify the tag:

```bash
git -c gpg.ssh.allowedSignersFile=keys/allowed_signers tag -v v0.33.0
```

The archive also ships `keys/release-signing.pub`, `keys/allowed_signers` and
this file, so verification needs only OpenSSH.

## Rotation

Generate a new key with the script under a new file name, add its public key to
`keys/allowed_signers` (keep the old line for old releases), and record the new
fingerprint in the release notes. Never reuse a key after compromise; old
signatures remain verifiable with the old public key.
