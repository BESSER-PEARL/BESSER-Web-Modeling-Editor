# Software Diversity Card metamodel

This document reconstructs the original Software Diversity Card (SDC) metamodel from Joan Giner-Miguelez and colleagues' paper, *The Software Diversity Card: A Framework for Reporting Diversity in Software Projects*, section 5.1 and Figures 2–5. It also notes how the local SoftwareDiversityCard repository's Langium grammar represents those concepts. This is documentation of Joan's work, not the current BESSER Team Card metamodel.

The diagrams below split the paper's model into its three areas for readability. They reconstruct the figures; associations are drawn as ordinary links where the paper uses association classes or n-ary notation, with the differences explained in the text. Multiplicities are included where they can be read confidently from the figures. The source figures remain authoritative for their exact graphical notation.

## Individuals and groups

```mermaid
classDiagram
    Group <|-- Team
    Group <|-- Organization
    Group <|-- TargetCommunity
    Individual "*" -- "0..1" Country
    Group "*" -- "*" Country
    Individual "*" -- "*" Disability
    Individual "*" -- "*" Ethnicity
    Individual "*" -- "*" Race
    Individual "*" -- "*" Gender
    Individual "*" -- "0..1" SexualOrientation
    Individual "*" -- "0..1" Religion
    Group "*" -- "*" Disability
    Group "*" -- "*" Ethnicity
    Group "*" -- "*" Race
    Group "*" -- "*" Gender
    Group "*" -- "*" SexualOrientation
    Group "*" -- "*" Religion
    Individual "*" -- "1..*" Language : speaks
    Group "*" -- "1..*" Language : speaks
    class Individual {
        String name
        Integer age
        String location
        WorkplaceType workplaceType
        EducationalLevel educationalLevel
        SESType socioEconomicStatus
        SkillLevelType skillLevel
        Double tenure
    }
    class Group {
        String name
        String description
        Integer startingAgeRange
        Integer endingAgeRange
        String locations [1..*]
        WorkplaceType workplaceType
        EducationalLevel educationalLevels [1..*]
        SESType socioEconomicStati [1..*]
        SkillLevelType skillLevels [1..*]
        Double averageTenure
    }
    class Country {
        String shortName
        String fullName
        String alphaCode
    }
    class Language {
        String name
        String code
    }
    class Disability {
        String name
    }
    class Ethnicity {
        String name
    }
    class Race {
        String name
    }
    class Gender {
        String name
    }
    class SexualOrientation {
        String name
    }
    class Religion {
        String name
    }
    class SpokenLanguage {
        LanguageLevel proficiency
    }
    class GroupSpokenLanguage {
        LanguageLevel proficiencies [1..*]
    }
```

The paper's `SpokenLanguage` and `GroupSpokenLanguage` are **association classes** on the respective Individual–Language and Group–Language associations. They record individual proficiency and the set of group proficiencies. They are shown as separate classes above because a simple Mermaid class diagram does not faithfully express the association-class notation. `Country` and `Language` are depicted as external ISO 3166 and ISO 639 concepts.

A group describes aggregated characteristics; it does not assert that every individual has every reported value. `Team`, `Organization` and `TargetCommunity` specialize `Group`. The paper explicitly allows a project to report a team profile without individual member profiles.

## Teams and participation

```mermaid
classDiagram
    Individual <|-- Participant
    Participant <|-- InternalParticipant
    Group <|-- Team
    Team <|-- DevelopmentTeam
    Team <|-- NonCodingContributorTeam
    Team <|-- TesterTeam
    Team <|-- PublicReporterTeam
    Team <|-- LabourForce
    Team "*" -- "*" Participant : membership
    TeamParticipant .. Team : qualifies membership
    TeamParticipant .. Participant : qualifies membership
    TeamParticipant .. Date : startDate
    LabourForce "*" -- "0..1" Country
    class Team {
        String description
        DateTime startDate
        DateTime endDate [0..1]
        Integer teamSize
        Integer iterations
    }
    class TesterTeam {
        TestType testType
        String testersBackground
        String testingGuidelines
        String appMaturity
    }
    class PublicReporterTeam {
        ReporterType type
        String reportingMethod
        String reportingPlatform
    }
    class TeamParticipant {
        RoleType role
        DateTime endDate [0..1]
    }
    class Date {
        DateTime date
    }
    class InternalParticipant {
        String participantId
    }
    class LabourForce {
        Double salary [0..1]
        String labourRights [*]
        String company
    }
```

In Figure 3, `TeamParticipant` qualifies a **ternary association** involving a Team, a Participant, and a Date labeled `startDate`. The dashed links above are a readable approximation, not three independent associations. The four functional team kinds and the labour-force classification are described as independent specialization sets: for example, a testing team can also be a labour force. The figure shows `LabourForce` as a specialization of Team, while the text discusses internal and external sourcing. The figure does not itself define separate internal/external labour-force subclasses.

## Usage context

```mermaid
classDiagram
    SocialContext "*" -- "*" Language : spoken
    SocialContext "*" -- "0..1" Country
    SocialContext "1" -- "*" UseCase
    SocialContext "*" -- "*" Team
    UseCase "*" -- "*" Adaptation
    UseCase "*" -- "*" TargetCommunity
    Adaptation "*" -- "*" TargetCommunity
    Adaptation "*" -- "*" Team
    class SocialContext {
        String description
        String culturalTraits [*]
    }
    class UseCase {
        String description
    }
    class Adaptation {
        String description
        String release
    }
```

The paper uses these concepts to describe the environment in which software is used, its intended use cases and communities, and adaptations for particular communities. `Team` and `TargetCommunity` are the same concepts introduced above.

## Governance

The complete original SDC metamodel also includes governance; this section documents Joan's model and does **not** add governance to BESSER's Team Card scope.

```mermaid
classDiagram
    Governance "*" -- "*" Body
    Governance "*" -- "*" Rule
    Body "*" -- "*" Individual
    Body "*" -- "*" Organization
    Individual "*" -- "*" TargetCommunity
    Rule <|-- LeaderDriven
    Rule <|-- Majority
    Rule <|-- PhasedRule
    Rule "1" -- "*" PhasedRule : default
    Rule "1..*" -- "*" PhasedRule : ordered phases
    class Governance {
        ProjectType projectType
    }
    class Body {
        BodyType type
    }
    class Rule {
        String name
        CollaborationType appliedTo
        Stage stage
        String queryFilter
    }
    class Majority {
        RangeType range
        Integer minVotes
    }
```

The paper imports `Rule`, `LeaderDriven`, `Majority` and `PhasedRule` from a separate governance language. The `default` and ordered `phases` associations connect a `PhasedRule` with its constituent `Rule` instances. The paper's governance diagram also associates individuals with target communities.

## Local DSL and paper differences

The repository's [`swdc-dsl.langium`](https://github.com/SOM-Research/SoftwareDiversityCard/blob/main/src/language/swdc-dsl.langium) is an executable textual grammar, not a verbatim serialization of every class and association in Figures 2–5. Key differences are:

| Paper | Local Langium grammar |
| --- | --- |
| `Individual` and `Participant` / `InternalParticipant` hierarchy | One `Participant` rule with individual fields and optional `participantId`. |
| `Group` and characteristic classes such as `Gender`, `Ethnicity`, `Disability` and `Religion` | `Group` is a grammar fragment incorporated into team, organization and target-community rules; most characteristics are strings or string lists. There is no separate `Race` field in the grammar. |
| Individual and group language associations with separate association classes | `SpokenLanguage` holds a language and proficiency; it appears as a repeated field on participants and groups. |
| Team participation is a ternary association qualified by `TeamParticipant` | Each team has optional `teamParticipants`, each with a participant reference, one role, required `startingDate` and optional ending date. |
| `LabourForce` includes optional salary and company | An optional `LabourForce` fragment contains salary, labour rights and country; if the fragment is present, those grammar fields are required. No company field is declared there. |
| Tester and reporter types include `testType` / `ReporterType` | The grammar includes tester background, guidelines and maturity, and reporter method and platform, but no matching type fields. |
| Governance imports structured rule classes | The grammar has `Governance`, `Body`, and string-valued governance processes; it does not implement those imported rule classes. |
| Usage-context diagram links social contexts and use cases | `SocialContext` has related-team references, but the grammar does not declare a direct SocialContext–UseCase reference. |

The grammar's entry `Model` additionally carries `softwareName` and `softwareDescription` and contains the lists of declared teams, participants, organizations, target communities, bodies, governance, social contexts, use cases and adaptations. Its required/optional fields and list cardinalities should be read directly from the grammar; they do not always match the paper figure. For example, an SDC DSL team requires an age range, at least one location and at least one country, whereas several other group fields are optional.

### Enumerations declared in the local grammar

- **BodyType:** `funders`, `directors`, `administrators`, `other`.
- **RoleType:** `reporter`, `documentor`, `translator`, `developer`, `commenter`, `reactor`, `reviewer`, `merger`, `developerRelations`.
- **SESType:** `upperClass`, `upperMiddleClass`, `middleClass`, `lowerMiddleClass`, `lowerClass`.
- **SkillLevelType:** `expert`, `proficient`, `advanced`, `competent`, `beginner`.
- **LanguageLevelType:** `a1`, `a2`, `b1`, `b2`, `c1`, `c2`.
- **EducationalLevelType:** `earlyChildhood`, `primary`, `lowerSecondary`, `upperSecondary`, `postSecondaryNonTertiary`, `shortCycleTertiary`, `bachelorEquivalent`, `masterEquivalent`, `doctorateEquivalent`.
- **WorkplaceType:** `remote`, `hybrid`, `presential`.

The grammar also enumerates `ISO3166` country names and `ISO639` language names; consult the grammar for the complete literal lists. The paper's `ProjectType`, `TestType`, `ReporterType` and imported governance types are not defined by corresponding enum rules in this grammar.

## Sources

- Paper: [The Software Diversity Card](https://arxiv.org/abs/2503.05470), section 5.1, Figures 2–5, pages 16–20.
- Repository: [Langium grammar](https://github.com/SOM-Research/SoftwareDiversityCard/blob/main/src/language/swdc-dsl.langium) and [BESSER example](https://github.com/SOM-Research/SoftwareDiversityCard/blob/main/examples/besserCard.swdc).
- Related BESSER documentation: [Current user metamodel](USER_MODEL_CURRENT_METAMODEL.md) and [Team Card draft](TEAM_CARD_METAMODEL_DRAFT.md).
