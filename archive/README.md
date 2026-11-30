# archive/

Files taken out of the factory during the Werk030 rename (`docs/RENAME-PLAN.md`), kept here only
until someone deletes them. Nothing in the factory reads from this folder, and the rename scan skips it.

| Path | What it is | Why it left |
|---|---|---|
| `skills/soultech-marketplace-web/` | Repo profile skill for one company's product | Product-specific; belongs in that product's own repo |
| `skills/soultech-marketplace-agents/` | Repo profile skill for one company's product | Product-specific; belongs in that product's own repo |
| `docs/04-SOULTECH-CONTEXT.md` | One company's roles, products, verify commands and rules | Company-specific; replaced by `docs/templates/ADOPTER-CONTEXT.md` |
| `docs/07-STACK-BLUEPRINT.md` | One company's stack across its products | Company-specific; lasting choices live in `docs/08-TECHNOLOGY-REGISTER.md` and the FADRs |
| `docs/FACTORY-ADOPTION-GUIDE.md` | Second adoption guide | Merged into `docs/09-FACTORY-ADOPTION.md` |

To delete everything here: `git rm -r archive/`.
