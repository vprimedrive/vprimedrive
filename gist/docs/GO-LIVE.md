# Before going live with real money

Gist is a prototype. This is what has to be in place before it can hold or move real customers' money in
Nigeria. None of it is built here. It is a checklist for the team, not legal advice: confirm the details
with Nigerian counsel and the regulators, because the rules change.

## 1. Licence to hold customer funds

* Holding money in user wallets needs a **CBN Mobile Money Operator (MMO)** licence, **or**
* A **banking-as-a-service** partnership with a licensed bank, microfinance bank (MFB) or MMO. The partner holds
  the funds and the ledger of record; Gist is the app on top. Most new entrants start here.
* Wallet balances must sit in a **trust/settlement account** at the licensed partner, reconciled daily against
  Gist's internal ledger.
* Escrow (Safe-Buy) and group savings (Ajo) hold money on behalf of others. Confirm with counsel and the partner
  that they fit the licence, and whether Ajo needs cooperative or other approval.

## 2. Real identity checks (KYC)

* Real **BVN** (NIBSS) and **NIN** (NIMC) verification through a licensed KYC vendor, replacing the mock.
* **Liveness / selfie match** against the BVN or NIN photo.
* Tier limits and documents from the CBN's tiered KYC framework, kept current as the CBN updates them.
* Business accounts: CAC registration checks before granting the Verified Business badge.

## 3. AML and fraud

* **Real-time transaction monitoring** (velocity, structuring, mule-account patterns) replacing the simple
  fraud-rule hook.
* **Sanctions and PEP screening** at onboarding and on an ongoing basis.
* Suspicious transaction reporting to the **NFIU**, with a named compliance officer and written AML/CFT policy.
* Case management for disputes, chargebacks and scam reports.

## 4. Data protection

* **Nigeria Data Protection Act (NDPA) 2023** compliance: lawful basis, privacy notice, consent for contact
  matching, data-subject rights, retention schedule, breach notification, and registration with the NDPC
  where required.
* Contact matching: the prototype uploads SHA-256 hashes of phone numbers. Phone numbers are a small space, so
  plain hashes can be reversed. Use a keyed hash with a server secret, rate limits, or private set intersection.
* Data residency requirements for financial data (check with the partner bank and counsel).

## 5. Security

* An independent **security review and penetration test** before launch, and regularly after.
* Secrets in a managed vault; separate production keys; no mock providers reachable in production
  (the API already refuses to start in production with the mock OTP provider).
* **End-to-end encryption** for chats, if promised to users, built on a vetted protocol (Signal). The prototype
  only does TLS in transit and encrypted media at rest.
* PCI DSS scope review if cards are ever added.
* Device binding, SIM-swap checks with the mobile networks, and step-up checks for large or unusual payments.

## 6. Operations

* 24/7 incident response, customer support and a published complaints process (CBN consumer protection rules).
* Daily reconciliation between the internal ledger, the partner bank and the payment provider; alerts on any
  mismatch.
* Real SMS OTP vendor, push notification credentials, monitoring, backups and disaster recovery tests.
