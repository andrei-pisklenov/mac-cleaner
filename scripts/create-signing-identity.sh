#!/usr/bin/env bash
# Creates a self-signed code signing certificate "Mac Cleaner Local Signing" in your login
# keychain, so builds of Mac Cleaner keep the same signature and macOS keeps the Full Disk
# Access permission across rebuilds.
#
# Run it yourself, once: it changes your login keychain and macOS asks for your password to
# trust the certificate for code signing. It is trusted only on this Mac.
#
# The trade-off: the key is usable by /usr/bin/codesign without a prompt, so any program that runs
# as you can sign code with it, and macOS then treats that code as Mac Cleaner, with its Full Disk
# Access. Only create it if you accept that (README, "Keep the permission across rebuilds").
# Remove it later in Keychain Access (login keychain, "Mac Cleaner Local Signing").
set -euo pipefail

NAME="Mac Cleaner Local Signing"
KEYCHAIN="${HOME}/Library/Keychains/login.keychain-db"

if security find-identity -v -p codesigning | grep -q "\"${NAME}\""; then
  echo "\"${NAME}\" already exists. Nothing to do."
  exit 0
fi

# A certificate of that name that is not a valid identity: an earlier run stopped before macOS
# trusted it (for example the password prompt was cancelled). A second import would make the name
# ambiguous, so stop here.
if security find-certificate -c "${NAME}" "${KEYCHAIN}" >/dev/null 2>&1; then
  echo "\"${NAME}\" is already in your login keychain but not trusted for code signing." >&2
  echo "In Keychain Access, either trust it for code signing or delete it (certificate and key), then run this again." >&2
  exit 1
fi

WORK="$(mktemp -d)"
trap 'rm -rf "${WORK}"' EXIT

cat > "${WORK}/cert.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = ${NAME}
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
EOF

openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
  -keyout "${WORK}/key.pem" -out "${WORK}/cert.pem" -config "${WORK}/cert.cnf" 2>/dev/null

# A random one-time password protects the temporary .p12 file only.
P12_PASS="$(openssl rand -hex 16)"
# macOS `security import` reads PKCS#12 files with the older 3DES/SHA-1 protection reliably,
# so ask for it explicitly (newer OpenSSL defaults to AES, which some macOS versions reject).
openssl pkcs12 -export -inkey "${WORK}/key.pem" -in "${WORK}/cert.pem" -name "${NAME}" \
  -keypbe PBE-SHA1-3DES -certpbe PBE-SHA1-3DES -macalg sha1 \
  -out "${WORK}/identity.p12" -passout "pass:${P12_PASS}"

security import "${WORK}/identity.p12" -k "${KEYCHAIN}" -P "${P12_PASS}" -T /usr/bin/codesign
security add-trusted-cert -r trustRoot -p codeSign -k "${KEYCHAIN}" "${WORK}/cert.pem"

if security find-identity -v -p codesigning | grep -q "\"${NAME}\""; then
  echo "Done. \"yarn package\" now signs with \"${NAME}\"."
else
  echo "\"${NAME}\" was imported but is not a valid code signing identity. Check it in Keychain Access." >&2
  exit 1
fi
