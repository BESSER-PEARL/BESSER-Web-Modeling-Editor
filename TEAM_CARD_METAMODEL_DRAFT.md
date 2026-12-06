# Team Card: first metamodel draft

This is a conceptual proposal for a Team Card perspective, based on the current editor user metamodel and Joan Giner-Miguelez et al.'s Software Diversity Card (SDC). It models the people involved in a software project and their teams; governance is explicitly outside this draft. This document records the initial proposal; a Team Card prototype now exists, but does not implement every concept below.

## Joan's model as implemented

The Langium grammar is the most precise local specification of the repository's DSL. The paper describes a broader reporting framework (especially sections 4?5); the grammar and paper should not automatically be treated as identical. The following is a compact reconstruction of the grammar, not a claim that every item is in scope for Team Card:

```mermaid
classDiagram
    Model "1" --> "0..*" Team
    Model "1" --> "0..*" Participant
    Model "1" --> "0..*" Organization
    Model "1" --> "0..*" TargetCommunity
    Model "1" --> "0..*" Governance
    Model "1" --> "0..*" Body
    Model "1" --> "0..*" SocialContext
    Model "1" --> "0..*" UseCase
    Model "1" --> "0..*" Adaptation
    Team "1" --> "0..*" TeamParticipant
    TeamParticipant "0..*" --> "1" Participant
    Team <|-- DevelopmentTeam
    Team <|-- NonCodingContributorTeam
    Team <|-- TesterTeam
    Team <|-- PublicReporterTeam
```

`Model` has software name and description. `Team` carries description, dates, optional team size and iterations, team participant references, group characteristics and optional labour-force information. `TeamParticipant` assigns one role and start date, with an optional end date, to a referenced participant. Group characteristics are grammar fragments flattened into teams, organizations and target communities; they are not independently linkable objects in the DSL. Group fields include age range, locations, workplace type, ethnicity, gender, disability, sexual orientation, religion, countries, education, spoken language, socioeconomic status, skill level and average tenure. `Participant` contains individual characteristics. The four team kinds add, respectively, general development, non-coding, testing-specific and reporting-specific context. Governance, bodies, adaptations, use cases, social contexts and target communities extend beyond team modeling. Grammar fields have their own required/optional rules; the diagram abstracts those details.

## Overlap and differences

| Joan's concept | Current BESSER user model | Treatment in draft |
| --- | --- | --- |
| Participant | `User` | Optional link to a user profile; no individual profiles required. |
| Age, gender, country | `Personal_Information` age, gender, nationality | Reuse dimensions where semantics match. Country/location and nationality are different; do not map automatically. |
| Disability | `Accessibility` / `Disability` | Reuse disability vocabulary; group-level statements do not imply an individual diagnosis. |
| Spoken language and proficiency | `Competence` / `Language` and CEFR | Reuse concepts; Joan's grammar uses language names while BESSER uses an ISO 639-3 code, requiring an explicit conversion. |
| Education | `Education.degreeType` | Related but not identical: Joan's educational levels are broader than BESSER's degree enum. |
| Skill level | `Skill.name` and `score` | Related: Joan has a general level; BESSER describes a named skill. Keep general level separately unless a skill is specified. |
| Religion | `Culture.religion` | Related, but Joan uses strings while BESSER uses a limited enum. |
| Team, team membership, roles and dates | No equivalent in the current condensed model | New concepts. Project roles belong to participation, not to the person globally. |
| Location, workplace, ethnicity, sexual orientation, socioeconomic status, tenure | No direct equivalent in the current condensed model | New optional dimensions, with explicit scope. |

Reusing an individual class directly for group values would be misleading: a team does not have one person's age or gender. The draft therefore uses explicit group observations whose dimensions can reference the same vocabulary and types as user attributes. An aggregate cannot be inferred from profiles unless deliberately computed with a defined population and method.

## Proposed extension

```mermaid
classDiagram
    TeamCard "1" --> "0..*" Group : describes
    Group "1" --> "0..*" GroupCharacteristic : has
    Group "1" --> "0..*" Participation : has
    Participation "0..*" --> "0..1" User : optional profile
    Participation "1" --> "0..*" ProjectRole : roles
    GroupCharacteristic "1" --> "0..*" CharacteristicValue : values
    class TeamCard {
        string name
        string description optional
    }
    class Group {
        string name
        string description optional
        GroupKind kind
        date startDate optional
        date endDate optional
        integer size optional
    }
    class Participation {
        string label optional
        date startDate optional
        date endDate optional
    }
    class ProjectRole {
        string name
    }
    class GroupCharacteristic {
        string dimension
        string aggregation
        string populationNote optional
    }
    class CharacteristicValue {
        string value
        number count optional
        number percentage optional
    }
```

**TeamCard** is scoped to the current BESSER project; it does not introduce a separate software-project lifecycle. A project may persist over many releases and teams can change over time. **Group** is the root canvas element, analogous to `User` in the user profile. Group kinds initially are development, nonCodingContributor, tester, publicReporter and other; these correspond to Joan's team types, with `other` for project stakeholders who do not fit them. A card may contain several groups, including a stakeholder group. A group can exist with no modeled participants.

**GroupCharacteristic** holds a dimension and the meaning of its values: `observedValues`, `range`, `countDistribution`, `percentageDistribution`, or `average`. A range uses two values marked minimum and maximum by their order; an average uses one numeric value. Count/percentage are optional on each value but required for their corresponding distribution. `populationNote` records the population or denominator when known. Empty/unknown is distinct from zero. Multiple values merely state reported values; they do not mean every member has each value. Dates, size and all sensitive dimensions are optional. Proposed dimensions are age, gender, nationality, location, workplaceType, disability, religion, language, education, skill, ethnicity, sexualOrientation, socioeconomicStatus and tenure. Language values need a code and optional CEFR level; skill values can include an optional named skill and level. Structured value types and validation must be specified during implementation; the diagram intentionally shows the common shape only.

**Participation** represents an optional modeled member or stakeholder in a specific group, not a requirement to create a user profile. A label can describe a participant without binding them to an existing `User`; an optional reference can connect to an existing profile. Multiple roles are possible. `ProjectRole.name` is an extensible label, with suggestions from Joan's role vocabulary: developer, reporter, documentor, translator, commenter, reactor, reviewer, merger and developerRelations. Company role and project role are distinct; company roles and organizations are deferred until there is a concrete need. Group size need not equal the number of modeled participations: the latter may be incomplete.

Suggested constraints: size and counts are nonnegative integers; percentages are between 0 and 100; start dates do not follow end dates; an age range has minimum ? maximum. Do not require percentages to total 100 without a declared exhaustive, mutually exclusive population. Do not derive a member's attributes from group observations or treat missing data as absence.

## Example

A card for a project has a `development` group of size 15, with age range 25?36 and reported languages English/C1 and French/B2. These are group observations, not statements that every developer speaks both languages. It may also contain a `tester` group of size 18. Neither group needs individual User profiles. If desired, one participation can reference an existing User and have project roles `developer` and `reviewer`; that reference does not change the reported group distributions.

## Editor and export direction

A Team Card entry between Editors and Settings could open a profile-like canvas and form: start with a Group tile, add characteristic tiles and optional participants/roles, hide structural containers where useful, and serialize a separate Team Card document. Reuse user-profile rendering and editing components where their semantics match, while maintaining a separate model type and validation. This paragraph records the initial proposal; the implemented editor differs in placement and interaction.

Joan's repository has JSON and Markdown generators. A later Team Card generator can produce JSON and a human-readable Markdown card for this subset, but it cannot claim full SDC compatibility: required SDC fields and out-of-scope governance/context may be missing, and mapping between enumerations and group aggregates requires explicit rules. The prototype now has a team-only JSON and Markdown generator; it does not claim full SDC compatibility.

## Deliberately deferred decisions

- Governance, bodies, decision processes, funding, labour rights and salary; target-community modeling, adaptations and social context are also beyond this team-only draft.
- Whether stakeholder groups need a dedicated kind, and whether a member may belong to multiple groups (the proposed independent participations permit this).
- A richer typed observation model for language proficiency, named skills, ranges, distributions, provenance and time; mapping between individual profile fields and aggregate dimensions.
- Company roles, organizations, tester-specific fields, reporting platforms and team iterations; add only after validating the initial scope.
- Exact persistence format, UX, backend reference model, export schema and compatibility with Joan's required grammar fields.

## Sources

- Paper: [The Software Diversity Card](https://arxiv.org/abs/2503.05470), especially sections 4?5.
- Joan's [DSL](https://github.com/SOM-Research/SoftwareDiversityCard/blob/main/src/language/swdc-dsl.langium); examples and generators are in the same repository.
- Current editor model: `USER_MODEL_CURRENT_METAMODEL.md` and `packages/editor/src/main/packages/user-modeling/usermetamodel_buml_short.json`.
