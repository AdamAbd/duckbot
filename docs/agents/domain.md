# Domain docs

This file tells the engineering skills how to use the domain documentation of this repository.

This repository has a single-context layout:

```
/
├── GLOSSARY.md     Technical Names and forbidden terms
└── docs/
    ├── README.md   index of the documentation
    └── adr/        architecture decisions
```

## Before you explore the code

- Read [GLOSSARY.md](../../GLOSSARY.md).
- Read the ADRs in [docs/adr/](../adr/) that apply to your work area.
- Use [docs/README.md](../README.md) to find the related architecture and roadmap documents.

## Use the glossary terms

Use the exact Technical Names from the glossary in issue titles, proposals, hypotheses, and test names. Never use a term listed under *Do not use*.

If a concept is not in the glossary, first look for an existing term. If there is a real gap, record it for the `/domain-modeling` skill.

## Report ADR conflicts

If your output conflicts with an ADR, say so clearly. Never override an ADR silently. For example:

> _This conflicts with ADR 0014 (shadcn on Base UI). It is worth a new discussion because…_
