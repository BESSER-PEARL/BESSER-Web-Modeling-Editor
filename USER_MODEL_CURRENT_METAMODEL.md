# Current BESSER user modeling metamodel

This is a reconstruction of the user concepts in the editor?s active condensed reference model, not the full original language or a proposed Team Card extension. A user diagram contains instances of these classes. Multiplicities below are those declared in the reference model, not a claim that every constraint is enforced by the interface.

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
    class User {
        str name
    }
    class Personal_Information {
        int age
        str lastName
        str firstName
        str nationality_iso3166
        str address
        GenderEnum gender
    }
    class Competence {
    }
    class Accessibility {
    }
    class Culture {
        ReligionEnum religion
    }
    class Language {
        str iso693_3
        CEFR level
    }
    class Skill {
        str name
        str score
    }
    class Education {
        str fieldOfDegree
        DegreeEnum degreeType
        str providedBy
        str degreeName
    }
    class Disability {
        str name
        str description
        AspectsEnum affects
    }
    class Goal {
        str name
        str description
        datetime deadline
    }
```

The arrows show the profile hierarchy for readability; the source declares most of these as bidirectional relationships with navigability metadata. Each child has multiplicity 1 at its parent end.

## Enumerations in the reference file

- **ReligionEnum**: `Islam`, `Hinduism`, `Other`, `Christianity`, `Folk_Religion`, `Irreligion`, `Buddhism`
- **OutputEnum**: `video`, `image`, `text`, `audio`
- **InputEnum**: `video`, `click`, `image`, `text`, `voice`
- **GenderEnum**: `Male`, `Other`, `Female`
- **AspectsEnum**: `Sight`, `Mental_Health`, `Mobility`, `Hearing`, `Social_Relationships`, `Cognitive`, `Memory`, `Learning`, `Speech`
- **DegreeEnum**: `Doctorates_degree`, `High_school_diploma`, `Masters_degree`, `Certificate`, `Bachelors_degree`
- **TraitsEnum**: `Extravert`, `Pessimistic`, `Intelligent`, `Disagreeable`, `Feeling`, `Excessive`, `Controlled`, `Agreeable`, `Openminded`, `Thinking`, `Introvert`, `Closeminded`, `Judging`, `Perceiving`, `Sensing`, `Tempered`, `Indulgent`, `Resilient`, `Optimistic`, `Neurotic`
- **CharacteristicsEnum**: `Anxious`, `Disorderly`, `Tense`, `Warm`, `Kind`, `Loyal`, `Helpful`, `Artistic`, `Careless`, `Reliable`, `Quiet`, `Imaginative`, `Retiring`, `Cold`, `Cooperative`, `Contended`, `Unfriendly`, `Reserved`, `Inventive`, `Sympathetic`, `Calm`, `Talkative`, `Moody`, `Thorough`, `Faultfinding`, `Frivolous`, `Commonplace`, `Dominant`, `Organised`, `Stable`, `Shy`, `Worrying`, `Efficient`, `Assertive`
- **CEFR**: `C1`, `B1`, `A1`, `B2`, `C2`, `A2`
- **StylesEnum**: `formal`, `informal`

## Editor and implementation boundaries

- `Competence` and `Accessibility` are hidden grouping containers on the canvas; the transmitted model retains them.
- The editor hides `Personal_Information.firstName`, `lastName`, `address`, `Education.providedBy`, `degreeName`, and `Goal.name` and `deadline`. These remain in the reference model.
- The reference file also contains relationships whose endpoint classes are absent. They are excluded from the diagram because they do not establish relationships between supported classes. The file includes four OCL constraints; see the source for their exact expressions and check enforcement separately.
- B-UML export represents criteria as slot values: comparison operators such as `<` are not preserved on round trip, according to the backend documentation.

## Sources

- Active editor reference: `packages/editor/src/main/packages/user-modeling/usermetamodel_buml_short.json` (also imported by workspace and profile form).
- Editor visibility: `packages/editor/src/main/packages/user-modeling/hidden-containers.ts` and `hidden-attributes.ts`.
- Backend overview and export behavior: `BESSER/docs/source/buml_language/model_types/user_diagram.rst`. Its nine-class summary omits Goal, which appears in the current editor reference.
- This reconstruction does not assert equivalence with the backend reference model; see the linked SDC and connected-metamodel documents for the subsequent comparison.
