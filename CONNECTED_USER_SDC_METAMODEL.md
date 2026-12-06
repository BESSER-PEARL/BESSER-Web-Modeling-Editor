# Connected user and Software Diversity Card metamodel

This is a **conceptual proposal**, not a description of a metamodel already implemented in BESSER. It connects the current condensed BESSER User Profile model with the team-related parts of Joan Giner-Miguelez et al.'s Software Diversity Card (SDC). The aim is to share human-characteristic concepts while preserving the distinction between an individual profile and statements about a group.

This proposal focuses on teams and project stakeholders. Governance, bodies, decision rules, target-community usage context and software adaptations are deliberately left for separate work. The original SDC includes them; see the [SDC metamodel](SOFTWARE_DIVERSITY_CARD_METAMODEL.md).

## Proposed connected metamodel

```mermaid
classDiagram
    User "1" --> "0..1" Personal_Information
    User "1" --> "0..1" Competence
    User "1" --> "0..1" Accessibility
    User "1" --> "0..1" Culture
    User "1" --> "0..*" Goal
    Competence "1" --> "0..*" Language
    Competence "1" --> "0..*" Skill
    Competence "1" --> "0..*" Education
    Accessibility "1" --> "0..*" Disability

    TeamCard "1" --> "0..*" Group : describes
    Group "1" --> "0..*" Participation : has
    Participation "0..*" --> "0..1" User : optional profile
    Participation "1" --> "0..*" ProjectRole : roles
    Group "1" --> "0..*" GroupObservation : reports
    GroupObservation "1" --> "1" CharacteristicDimension : describes
    GroupObservation "1" --> "1..*" ReportedValue : contains

    class User {
        String name
    }
    class Personal_Information {
        Integer age
        String firstName
        String lastName
        String nationality_iso3166
        String address
        GenderEnum gender
    }
    class Competence {
    }
    class Language {
        String iso693_3
        CEFR level
    }
    class Skill {
        String name
        String score
    }
    class Education {
        String fieldOfDegree
        DegreeEnum degreeType
        String providedBy
        String degreeName
    }
    class Accessibility {
    }
    class Disability {
        String name
        String description
        AspectsEnum affects
    }
    class Culture {
        ReligionEnum religion
    }
    class Goal {
        String name
        String description
        DateTime deadline
    }
    class TeamCard {
        String name
        String description
    }
    class Group {
        String name
        String description
        GroupKind kind
        Integer size
        Date startDate
        Date endDate
    }
    class Participation {
        String label
        Date startDate
        Date endDate
    }
    class ProjectRole {
        String name
    }
    class GroupObservation {
        AggregationKind aggregation
        String populationNote
    }
    class CharacteristicDimension {
        String name
    }
    class ReportedValue {
        String value
        Integer count
        Decimal percentage
    }
```

The upper part retains the **current condensed User Profile structure**. Its multiplicities are the declared editor reference-model multiplicities, as documented in [Current BESSER user modeling metamodel](USER_MODEL_CURRENT_METAMODEL.md); they are not a claim that every rule is enforced by the interface. The lower part proposes new Team Card concepts and multiplicities. Names and types in the proposal are illustrative and are not yet a finalized schema.

A `TeamCard` can describe several groups: for example, a development team, a testing team, and a group of non-coding contributors or other stakeholders. A `Group` can have no individual participations. `Participation` expresses membership or involvement in a particular group and records project roles and dates. It can optionally link to a `User` profile; the same user may have several participations and roles in different groups. A participation can also be represented by a label alone, without a profile.

`GroupObservation` records what is reported **about the group**, not an attribute value that automatically applies to every individual. Its `CharacteristicDimension` identifies the kind of characteristic, such as age, language or skill. `ReportedValue` carries the reported value and optional count or percentage. The aggregation says how to interpret it. The model does not infer a group observation from profiles, or individual values from an observation.

The shared dimensions are a **semantic connection**, not an existing association between BESSER's `Personal_Information`, `Language`, `Skill`, etc. and `CharacteristicDimension`. A concrete implementation could introduce a controlled dimension catalog or explicit mapping. It should not directly reuse an individual `age: Integer` slot as the representation of a group's age range.

## Relationship to both source metamodels

| Connected concept | BESSER User Profile | Software Diversity Card | Proposed treatment |
| --- | --- | --- | --- |
| Individual | `User` and its personal dimensions | `Individual`, specialized by `Participant` | Keep `User`; an optional participation link connects a modeled person to a group. A user can also be an end user who is not a team participant. |
| Group/team | No group root in the condensed user model | `Group`, with `Team` and team kinds | Add `Group` and a `kind` in the initial subset; refine into subclasses only if their specific fields are needed. |
| Membership and role | No equivalent in the condensed model | `TeamParticipant`, with role and dates | Add `Participation` and project roles. The same person may have multiple roles and participations. |
| Personal characteristics | `Personal_Information` | Individual and group demographic dimensions | Reuse names and vocabularies where semantics match; represent group values through observations. |
| Competence | `Competence`, `Language`, `Skill`, `Education` | Spoken languages, language levels, skill and education levels | Reuse relevant dimension concepts, with explicit mappings between different codes and classifications. |
| Accessibility | `Accessibility`, `Disability` | Individual and group disabilities | Reuse the dimension and, where appropriate, vocabulary; keep individual and group statements separate. |
| Culture | `Culture.religion` | Religion and other social characteristics | Religion overlaps; other culture and SDC characteristics require separate dimensions. |
| Goals | `Goal` | No direct equivalent in the scoped team subset | Retain in the User Profile; group or project goals need a separate design if required. |
| Workplace and tenure | No direct equivalent in the condensed model | Workplace type, location, tenure and average tenure | Add these as optional group dimensions or participation-related properties after their meaning is agreed. |

## Value and classification mappings

The models overlap in subject matter but are not interchangeable field by field:

| Dimension | Mapping needed |
| --- | --- |
| Language | BESSER stores `iso693_3` (the spelling in its current model) and a CEFR level. The SDC DSL uses ISO 639 language-name literals and lowercase CEFR literals. Convert through an explicit language-code mapping and normalize CEFR values; do not assume every name maps unambiguously. |
| Education | BESSER's `DegreeEnum` covers selected qualification types. SDC educational levels use a broader progression. Define a partial mapping and preserve an unmapped original value instead of silently coercing it. |
| Skill | A BESSER `Skill` has a name and a free-text score. The SDC grammar has a general `skillLevel` with a fixed set of levels. A general level is not automatically a score for a named skill. |
| Location, country and nationality | The current User Profile has nationality; SDC also describes location and country. A person's nationality is not automatically their workplace or country of residence. |
| Gender, religion and disability | The current BESSER model uses limited enumerations in places where SDC uses strings or separate concepts. Preserve source values when there is no exact match. |

## Proposed observation rules

- `AggregationKind` can initially include `observedValues`, `range`, `countDistribution`, `percentageDistribution` and `average`. These are proposed values, not an existing BESSER enum.
- An observed-values list states which values were reported; it does not assert that every group member has each value. A range needs a clearly defined lower and upper value; an average needs a numeric value and a meaningful unit where applicable.
- A distribution needs a defined population or denominator when percentages are reported. Do not require percentages to total 100 unless the categories are known to be exhaustive and mutually exclusive.
- Missing or undisclosed information is not zero. Group size need not equal the number of modeled participations; participation records may be incomplete.
- Sizes and counts are nonnegative; percentages are between 0 and 100; and an end date, if given, is not before the corresponding start date.
- These are design constraints for the proposal. Their validation, optionality, typed values, provenance and time period must be specified when a concrete metamodel is implemented.

## Example

A Team Card for a software project describes a development `Group` of 15 people. It reports an age range of 25–36 and observed spoken languages English and French. The group has no requirement to list 15 individual profiles. One optional `Participation` may link a `User` profile and list the project roles developer and reviewer. The group's observations do not imply that this person is 25–36 or speaks both languages; the individual profile contains its own statements.

## Current implementation boundary

The existing Team Card editor currently derives its palette metamodel by cloning the condensed User Profile reference, renaming the root to `Group`, and adding `Participant` and team-specific characteristic classes. A group can optionally be classified as an organization or a team. It reuses the User Profile canvas. The proposed `TeamCard`, `Participation`, `ProjectRole`, typed `GroupObservation`, `CharacteristicDimension`, and `ReportedValue` classes and optional links to existing user profiles are **not all implemented** as shown in the diagram. In particular, current characteristic values and roles are stored as text, and the proposed semantic mappings and aggregation constraints are not fully enforced. This document is a design target for discussion rather than a claim of implementation parity.

## Sources

- [Current BESSER user modeling metamodel](USER_MODEL_CURRENT_METAMODEL.md) and [Team Card draft](TEAM_CARD_METAMODEL_DRAFT.md).
- [Software Diversity Card metamodel](SOFTWARE_DIVERSITY_CARD_METAMODEL.md) and the [SDC paper](https://arxiv.org/abs/2503.05470), section 5.1.
- [Current Team Card editor metamodel](packages/webapp/src/main/features/team-card/team-metamodel.ts).
- [Original User Modeling Language metamodel](https://github.com/BESSER-PEARL/User-Modeling-Language/blob/main/metamodel/usermetamodel_buml.py). The diagram above uses the condensed subset currently exposed by BESSER, not all concepts in that original model.
