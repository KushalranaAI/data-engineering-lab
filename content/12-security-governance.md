---
chapter: 12
title: Security and governance
question: Which of QuickBite's data is sensitive, how is it protected at every stage, who may see it, and how long is it kept?
oneLine: Classify every column, protect personal data inside the pipeline, encrypt it in transit and at rest, keep passwords in a vault, give each person and service only the access they need, delete on schedule and on request, and log who looked at what.
minutes: 15
---

Chapter 11 put QuickBite's platform in the cloud. It now holds Priya's name, phone number, email, address and card details, along with every order she has placed, and the same for millions of other customers. Order 9137 is no longer just a row to count. It is a record about a person. This chapter is not a full security course. It covers what a data engineer needs in order to build pipelines that do not leak personal data, and to talk about it sensibly in an interview.

## In everyday life

Think of a bank branch. Brochures sit on the counter for anyone. The staff room needs an ID badge. Customer files are in locked cabinets that only some staff can open. The vault needs two keys, and every opening is written in a register. Old files are shredded on a schedule. Nobody decides these rules file by file: each kind of paper has a class, and the class decides the handling. Data works the same way.

## 12.1 PII and classification (Foundation)

**PII** (personally identifiable information) is any data that can identify a person, alone or combined with other data. Name, email, phone, home address and government ID are obvious. IP address, device ID, GPS location and browser fingerprint are less obvious and count too.

Every column gets a tier before the pipeline is built, and the tier decides the handling.

| Tier | QuickBite example | Handling |
|---|---|---|
| Public | The menu and prices | No restrictions |
| Internal | Business metrics, surrogate keys | Employees only, never shared outside |
| Confidential | Name, email, phone, last IP address | Encrypt, limit access, log every read |
| Restricted | Card numbers, government IDs, health records | All of the above, plus compliance rules and automatic deletion when retention ends |

Restricted data has its own rulebooks: PCI-DSS for payment card data, HIPAA for US health records.

Combinations matter. PIN code, birth date and gender together can point to one person, so "no single column is PII" does not make a table safe.

## 12.2 Four ways to hide personal data (Core)

Analysts study behaviour, developers need realistic test data, and the ML team needs training data. None of them need Priya's real email. Four techniques cover almost every case.

| Technique | What happens to `priya@example.com` | Reversible? | Typical use |
|---|---|---|---|
| Masking | Replaced with a realistic fake such as `user4782@masked.com` | No | Dev and test copies |
| Tokenization | Swapped for a random token; the token-to-value map sits in a secure vault | Yes, with vault access | Card payments; joins keep working |
| Pseudonymization | Replaced with a consistent fake ID such as `cust_abc789`, key stored separately | Yes, with the key | Analytics and research; GDPR recognises it as a protection |
| Anonymization | Identity removed for good: aggregate, generalise or drop the column | No | Public data, broad reports |

The query below shows three of the four on the practice data. It uses a plain hash to keep the example short; a real pipeline uses a keyed hash whose key lives in a vault, because an unkeyed hash of a small ID range can be guessed.

```sql run
SELECT
  'cust_' || substr(md5(CAST(customer_id AS VARCHAR)), 1, 8) AS customer_pseudonym,
  'user' || CAST(customer_id AS VARCHAR) || '@masked.example' AS masked_email,
  city,
  date_trunc('month', signup_date) AS signup_month
FROM customers
ORDER BY customer_id
LIMIT 10;
```

The pseudonym is the same every time for the same customer, the email is a fake of the right shape, and the signup date has been generalised to a month.

## 12.3 Where protection happens in the pipeline (Core)

```flow
title: Raw PII stays in a locked zone; analysts read the safe side
Raw zone: lake, PII included -> Protect step: drop, tokenize, pseudonymize -> Analytics warehouse: no raw PII -> Analysts: safe tables only
```

Data lands in the raw zone exactly as it came; very few people may read it and every read is logged. The transform stage (dbt or Spark) applies the classification automatically: drop columns nobody needs (card number, IP), tokenize the phone, pseudonymize the customer ID. What reaches the warehouse has no raw PII, but keys still join and counts still add up. Support genuinely needs real data to call Priya about a refund, so they get a special, audited role on the raw zone.

The rule: protection is pipeline code, never a manual step that someone might forget.

A missing protection step is how one mistake becomes a large leak. In 2019 an outside individual exploited what Capital One calls a "configuration vulnerability" and obtained data on approximately 100 million people in the US and approximately 6 million in Canada; the US banking regulator later imposed an $80 million penalty, citing weak risk assessment before the bank's move to the public cloud ([Capital One](https://www.capitalone.com/digital/facts2019/), [OCC](https://www.occ.gov/news-issuances/news-releases/2020/nr-occ-2020-101.html)).

## 12.4 Encryption and secrets (Core)

| Protection | What it is | What it guards against |
|---|---|---|
| Encryption in transit | Data on the network is encrypted with TLS, the same thing behind HTTPS | Someone listening on the network |
| Encryption at rest | Data on disk is encrypted (AES-256). Cloud object stores and warehouses do this by default, invisibly | Stolen disks, retired hardware |
| Secrets manager | The database password lives in a vault and the pipeline fetches it when it runs | Credentials leaking through code |

Companies with strict rules can supply their own encryption keys (on Google Cloud this is called CMEK).

Never put credentials in code. A password in a Python file ends up in Git, in logs and in screenshots, and Git keeps it in history even after you delete the line.

```python
# Wrong: the password is in the code
conn = psycopg2.connect(host="orders-db", password="SuperSecret123")

# Right: fetch it from a secrets manager at run time
from google.cloud import secretmanager
client = secretmanager.SecretManagerServiceClient()
name = "projects/quickbite/secrets/orders-db-password/versions/latest"
password = client.access_secret_version(name=name).payload.data.decode()
conn = psycopg2.connect(host="orders-db", password=password)
```

Stolen credentials are a real route in. In 2024 an attacker logged in to roughly 165 organisations' Snowflake accounts using passwords taken by malware from other machines. Investigators found no breach of Snowflake's own systems; the affected accounts had no multi-factor authentication, and some passwords had gone unrotated for years ([Mandiant](https://cloud.google.com/blog/topics/threat-intelligence/unc5537-snowflake-data-theft-extortion)).

## 12.5 Access control (Core)

**RBAC** (role-based access control) means permissions go to roles, and people go into roles.

```flow
title: Never grant to a person directly
Users: Asha, Ravi, the pipeline -> Roles: analyst, ops_delhi, data_engineer -> Permissions: read marts, not raw
```

When Ravi changes team you change his role. Two finer controls sit on top:

| Control | Effect | On BigQuery |
|---|---|---|
| Column-level security | `phone` exists in the table but is hidden for the marketing role | Policy tags on columns |
| Row-level security | The Delhi operations manager's query returns only Delhi orders | Row access policies |

**Least privilege**: every person and service account gets the minimum access needed. The pipeline's service account can read the source and write to the lake, but cannot drop tables. An analyst reads the marts but not the raw zone.

## 12.6 Retention, deletion and privacy law (Advanced)

A **retention policy** says how long each kind of data is kept before it is deleted automatically. Without one, a 10 TB lake can become 500 TB in three years, mostly data nobody reads, and every extra copy of personal data is extra risk.

| Data | QuickBite keeps it for | Why |
|---|---|---|
| Raw pipeline logs | 30 days | Useful for debugging, then useless |
| App activity logs | 90 days | Costly to store, little value after |
| A deleted user's data | Purged within 30 days | A deadline, not a preference |
| Transaction records | 7 years | Tax and financial record rules |
| Aggregated metrics | Indefinitely | Tiny, no personal data, useful for trends |

In practice this is table or partition expiration in the warehouse and lifecycle rules on storage buckets.

GDPR (the EU's law, covering EU residents' data) and India's DPDP Act, 2023 (Digital Personal Data Protection) share three ideas a data engineer designs for:

- **Right to deletion.** When someone asks, delete their data from every table and system.
- **Data minimisation.** Do not collect or copy what you do not need. If analytics has no use for home addresses, they never reach the pipeline output.
- **Consent and purpose.** Record what the person agreed to, and use the data only for that.

```flow
title: Priya asks QuickBite to delete her data
Request arrives -> Find every copy: catalog and lineage -> Delete in warehouse -> Delete in lake -> Record proof: no personal data kept
```

Lineage lists every table built from `dim_customer`, including the ones you would forget. The warehouse step is plain SQL:

```sql
DELETE FROM fct_orders
WHERE customer_key IN (SELECT customer_key FROM dim_customer
                       WHERE email = 'priya@example.com');
DELETE FROM dim_customer WHERE email = 'priya@example.com';
```

The lake is the hard part. With plain Parquet you must rewrite every file that contains her rows; on a 10 TB table partitioned only by date, that can mean rewriting the whole table. Table formats such as Iceberg and Delta Lake support row-level deletes on lake files. Design for deletion from day one.

Try it. [Open a lake that cannot delete](#/sandbox?preset=cs-deutsche-wohnen&select=lake): the incident "Delete my data" is already applied, so read what the lake must do, then turn on the table format setting and read it again. Elsewhere, pick "Delete my data" from the Incident menu; [the full platform's lake](#/sandbox?preset=hybrid&select=lake) already has the setting on. Then [build a pipeline where deleted means deleted](#/sandbox?preset=ch-forget).

That first scenario is based on a real case. In 2019 Berlin's data protection authority issued a fine of around 14.5 million euros against the property company Deutsche Wohnen for keeping tenants' personal data in an archive system that had no way to remove data no longer required. The authority's own release says the decision was not yet final, so treat the amount as the fine as issued, not as what was paid ([press release](https://www.datenschutz-berlin.de/fileadmin/user_upload/pdf/pressemitteilungen/2019/20191105-PR-Translation-Fine_DW.pdf)).

## 12.7 Audit logs and governance (Advanced)

**Audit logging** records who accessed what data and when: user, query text, time, tables touched. In finance and healthcare it is a legal requirement; everywhere else it is how you investigate a leak. Warehouses already log queries. Your job is to make sure logging is on, kept long enough, and watched for odd patterns, such as an analyst suddenly reading ten times more PII than usual.

**Data governance** is the organisation's rulebook for data: who owns each dataset, what quality is required, how schema changes are approved, how access is given and taken back, and who answers when data is wrong. It rests on tools you have already met.

| Part | Role |
|---|---|
| Classification (12.1) | The foundation: decides how strict everything else must be |
| Catalog (chapter 9) | Records owners, descriptions and lineage, for example Knowledge Catalog on Google Cloud or DataHub |
| Quality checks (chapter 10) | Enforce the standards automatically |
| Access control (12.5) | Enforces who can see what |
| Audit logs | Show who did see what |

The [tool library](#/tools) lists catalog and table-format tools side by side.

Interview habit: asked "how would you handle sensitive data?", name all six: classification, masking or tokenization, encryption and secrets, least-privilege access, retention and deletion, audit logs. Most early-career candidates name one or two.

## Wrong vs right

| Wrong | Why it's wrong | Say this instead |
|---|---|---|
| Copying production PII into dev "to test properly" | Real people's data in a less protected place | Mask it for dev and test |
| Password in the pipeline code | It ends up in Git and logs; anyone with the repo has production access | Fetch it from a secrets manager at run time |
| Giving analysts the raw zone "to be quick" | Everyone can read card numbers and phones | A protect step and a safe warehouse; raw zone for special roles only |
| Granting permissions to individual users | Unmanageable; people keep access after changing teams | RBAC: permissions to roles, users to roles |
| Keeping everything forever | Cost grows and every copy of PII is risk | A retention policy with automatic expiry |
| "We can't delete one user, the table is too big" | It breaks privacy law | Design for deletion: Iceberg or Delta, plus lineage to find every copy |
| Security added at the end | Hard to retrofit, gaps everywhere | Classify first; protection is part of the design |

## Revise in 60 seconds

- PII is anything that can identify a person, alone or combined. An IP address counts.
- Four tiers: public, internal, confidential, restricted. The tier decides the handling.
- Masking is a one-way fake for dev and test. Tokenization is reversible through a vault. Pseudonymization is a consistent fake ID, reversible with a key. Anonymization is one-way.
- Pipeline shape: locked and audited raw zone, a protect step in the transform, a safe warehouse for analysts.
- Encryption in transit is TLS; at rest is AES-256, on by default in the cloud. Secrets live in a vault, never in code.
- Access: RBAC, column-level and row-level security, least privilege.
- Retention expires data on schedule. Deletion on request needs lineage and a table format with row-level deletes. GDPR and India's DPDP Act both expect it.
- Audit logs show who saw what. Governance is catalog, quality, access and audit on top of classification.

## Practice

<details><summary>Is a user's IP address PII? What about city alone?</summary>

An IP address is PII: it can identify a person or household. City alone usually is not, but combined with other fields such as birth date, gender and PIN code it can become identifying.

</details>

<details><summary>The ML team wants to study each customer's ordering pattern over a year without knowing who they are. Which technique?</summary>

Pseudonymization. Replace the customer ID with a consistent pseudonym so one person's events still link together, and store the key separately.

</details>

<details><summary>Why tokenize card numbers instead of only encrypting the column?</summary>

With tokenization the warehouse never holds the card number at all, only a meaningless token. Only the payment system with vault access can turn it back, so far fewer systems ever touch the real value.

</details>

<details><summary>Marketing must not see phone numbers but support must. Both query the same table. What do you use?</summary>

Column-level security: hide the phone column for the marketing role and allow it for the support role. On BigQuery that is a policy tag on the column.

</details>

<details><summary>What does least privilege mean for the pipeline's own service account?</summary>

It gets only what the pipeline needs: read the source, write to its own lake paths and tables. It cannot drop tables, change schemas or read unrelated data.

</details>

<details><summary>A customer asks to be deleted. The lake stores plain Parquet partitioned by date. What is the problem, and the fix?</summary>

Removing one person means rewriting every file that holds their rows, possibly the whole table. Use a table format such as Iceberg or Delta Lake that supports row-level deletes, and use lineage to find every table that holds their data.

</details>

<details><summary>Name the six things to mention when asked how you would handle sensitive data.</summary>

Classification, masking or tokenization, encryption and secrets management, least-privilege access control, retention and deletion, and audit logging, all under governance.

</details>

## Next

Order 9137 has now been stored, formatted, queried, moved, modelled, processed in batch and as a stream, checked, hosted in a cloud and protected. Every piece exists. Chapter 13 puts them together under pressure: a repeatable way to design a whole data platform out loud, the way an interviewer will ask for it.
