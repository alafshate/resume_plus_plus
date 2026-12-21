//! The persisted workspace and the rules it must satisfy before it is written.
//! `src/lib/types.ts` mirrors these types; serde rejects unknown enum values.
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

pub const VERSION: u32 = 1;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SectionKind {
    Experience,
    Projects,
    Education,
    Volunteering,
    Skills,
    Certifications,
    Custom,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Fields {
    pub title: String,
    pub organization: String,
    pub location: String,
    pub start_date: String,
    pub end_date: String,
    pub url: String,
    pub details: String,
    pub bullets: Vec<String>,
    pub skills: Vec<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    #[serde(flatten)]
    pub fields: Fields,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct LibrarySection {
    pub id: String,
    pub kind: SectionKind,
    pub title: String,
    pub entries: Vec<Entry>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Profile {
    pub full_name: String,
    pub headline: String,
    pub email: String,
    pub phone: String,
    pub location: String,
    pub links: Vec<String>,
    pub summary: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Library {
    pub profile: Profile,
    pub sections: Vec<LibrarySection>,
}

/// Field-level edits that apply to one resume. Absent fields follow the library.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Overrides {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organization: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bullets: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skills: Option<Vec<String>>,
}
/// Linked items and sections share the ID of their library counterpart.
/// Detached ones outlived it and carry their own complete content.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ResumeItem {
    pub id: String,
    pub detached: bool,
    pub included: bool,
    pub locked: bool,
    pub overrides: Overrides,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ResumeSection {
    pub id: String,
    pub detached: bool,
    pub kind: SectionKind,
    pub title: Option<String>,
    pub included: bool,
    pub locked: bool,
    pub items: Vec<ResumeItem>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProfileOverrides {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub full_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub headline: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phone: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub links: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PageSize {
    Letter,
    A4,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub enum FontFamily {
    Calibri,
    Arial,
    Cambria,
    Georgia,
    #[serde(rename = "Times New Roman")]
    TimesNewRoman,
    #[serde(rename = "Segoe UI")]
    SegoeUi,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HeaderAlign {
    Left,
    Center,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DateFormat {
    Short,
    Long,
    Numeric,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Margins {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}
/// Margins are inches; font sizes and spacing are points.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Style {
    pub page_size: PageSize,
    pub page_limit: u32,
    pub margins: Margins,
    pub font_family: FontFamily,
    pub font_size: f64,
    pub name_size: f64,
    pub heading_size: f64,
    pub line_height: f64,
    pub section_spacing: f64,
    pub entry_spacing: f64,
    pub bullet_spacing: f64,
    pub accent_color: String,
    pub heading_rule: bool,
    pub heading_caps: bool,
    pub header_align: HeaderAlign,
    pub date_format: DateFormat,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Resume {
    pub id: String,
    pub name: String,
    pub created_at: u64,
    pub updated_at: u64,
    pub profile: ProfileOverrides,
    pub sections: Vec<ResumeSection>,
    pub style: Style,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProposalKind {
    Include,
    Exclude,
    Content,
    Order,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProposalSource {
    Rules,
    Manual,
    Ai,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Decision {
    Pending,
    Accepted,
    Rejected,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    pub id: String,
    pub kind: ProposalKind,
    pub section_id: String,
    pub item_id: Option<String>,
    pub fields: Overrides,
    pub order: Vec<String>,
    pub reason: String,
    pub terms: Vec<String>,
    pub source: ProposalSource,
    pub decision: Decision,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TailoringSession {
    pub id: String,
    pub title: String,
    pub company: String,
    pub description: String,
    pub resume_id: Option<String>,
    /// Fingerprint of the posting, resume, and library the proposals are for.
    pub basis: Option<String>,
    pub proposals: Vec<Proposal>,
    pub result_resume_id: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    System,
    Light,
    Dark,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub theme: Theme,
    pub default_style: Style,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Workspace {
    pub version: u32,
    pub library: Library,
    pub resumes: Vec<Resume>,
    pub sessions: Vec<TailoringSession>,
    pub settings: Settings,
}

impl Default for Style {
    fn default() -> Self {
        Self {
            page_size: PageSize::Letter,
            page_limit: 1,
            margins: Margins {
                top: 0.6,
                right: 0.7,
                bottom: 0.6,
                left: 0.7,
            },
            font_family: FontFamily::Calibri,
            font_size: 10.5,
            name_size: 20.0,
            heading_size: 11.5,
            line_height: 1.2,
            section_spacing: 10.0,
            entry_spacing: 6.0,
            bullet_spacing: 1.5,
            accent_color: "#1f2937".into(),
            heading_rule: true,
            heading_caps: true,
            header_align: HeaderAlign::Center,
            date_format: DateFormat::Short,
        }
    }
}
impl Default for Workspace {
    /// A new workspace has the standard sections and no entries.
    fn default() -> Self {
        let section = |id: &str, kind, title: &str| LibrarySection {
            id: id.into(),
            kind,
            title: title.into(),
            entries: vec![],
        };
        Self {
            version: VERSION,
            library: Library {
                profile: Profile::default(),
                sections: vec![
                    section("experience", SectionKind::Experience, "Work Experience"),
                    section("projects", SectionKind::Projects, "Projects"),
                    section("education", SectionKind::Education, "Education"),
                    section("skills", SectionKind::Skills, "Skills"),
                    section("volunteering", SectionKind::Volunteering, "Volunteering"),
                    section(
                        "certifications",
                        SectionKind::Certifications,
                        "Certifications",
                    ),
                ],
            },
            resumes: vec![],
            sessions: vec![],
            settings: Settings {
                theme: Theme::System,
                default_style: Style::default(),
            },
        }
    }
}

type Check = Result<(), String>;
fn text(label: &str, value: &str, max: usize) -> Check {
    if value.contains('\0') {
        return Err(format!("{label} contains an invalid character"));
    }
    if value.chars().count() > max {
        return Err(format!("{label} is too long ({max} characters maximum)"));
    }
    Ok(())
}
fn list(label: &str, values: &[String], count: usize, max: usize) -> Check {
    if values.len() > count {
        return Err(format!("{label}: {count} items maximum"));
    }
    values.iter().try_for_each(|value| text(label, value, max))
}
fn range(label: &str, value: f64, min: f64, max: f64) -> Check {
    if !(min..=max).contains(&value) {
        return Err(format!("{label} must be between {min} and {max}"));
    }
    Ok(())
}
fn required(label: &str, value: &str, max: usize) -> Check {
    if value.trim().is_empty() {
        return Err(format!("{label} is required"));
    }
    text(label, value, max)
}

impl Overrides {
    fn validate(&self) -> Check {
        for (label, value, max) in [
            ("Organization", &self.organization, 300),
            ("Location", &self.location, 200),
            ("Start date", &self.start_date, 40),
            ("End date", &self.end_date, 40),
            ("Link", &self.url, 500),
            ("Details", &self.details, 1000),
        ] {
            if let Some(value) = value {
                text(label, value, max)?;
            }
        }
        if let Some(title) = &self.title {
            required("Title", title, 300)?;
        }
        if let Some(bullets) = &self.bullets {
            list("Bullet points", bullets, 60, 2000)?;
        }
        if let Some(skills) = &self.skills {
            list("Skills", skills, 200, 120)?;
        }
        Ok(())
    }
    fn is_complete(&self) -> bool {
        self.title.is_some()
            && self.organization.is_some()
            && self.location.is_some()
            && self.start_date.is_some()
            && self.end_date.is_some()
            && self.url.is_some()
            && self.details.is_some()
            && self.bullets.is_some()
            && self.skills.is_some()
    }
}
impl From<&Fields> for Overrides {
    fn from(f: &Fields) -> Self {
        Self {
            title: Some(f.title.clone()),
            organization: Some(f.organization.clone()),
            location: Some(f.location.clone()),
            start_date: Some(f.start_date.clone()),
            end_date: Some(f.end_date.clone()),
            url: Some(f.url.clone()),
            details: Some(f.details.clone()),
            bullets: Some(f.bullets.clone()),
            skills: Some(f.skills.clone()),
        }
    }
}
impl ProfileOverrides {
    fn validate(&self) -> Check {
        for (label, value, max) in [
            ("Name", &self.full_name, 200),
            ("Headline", &self.headline, 200),
            ("Email", &self.email, 254),
            ("Phone", &self.phone, 60),
            ("Location", &self.location, 200),
            ("Summary", &self.summary, 3000),
        ] {
            if let Some(value) = value {
                text(label, value, max)?;
            }
        }
        list("Links", self.links.as_deref().unwrap_or(&[]), 12, 500)
    }
}
impl Style {
    fn validate(&self) -> Check {
        if !(1..=10).contains(&self.page_limit) {
            return Err("Page limit must be between 1 and 10".into());
        }
        for margin in [
            self.margins.top,
            self.margins.right,
            self.margins.bottom,
            self.margins.left,
        ] {
            range("Margins", margin, 0.25, 2.0)?;
        }
        range("Font size", self.font_size, 8.0, 14.0)?;
        range("Name size", self.name_size, 12.0, 36.0)?;
        range("Heading size", self.heading_size, 8.0, 20.0)?;
        range("Line height", self.line_height, 1.0, 2.0)?;
        range("Section spacing", self.section_spacing, 0.0, 30.0)?;
        range("Entry spacing", self.entry_spacing, 0.0, 24.0)?;
        range("Bullet spacing", self.bullet_spacing, 0.0, 12.0)?;
        let hex = self.accent_color.strip_prefix('#').unwrap_or("");
        if hex.len() != 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Accent color must look like #1f2937".into());
        }
        Ok(())
    }
}
impl Workspace {
    pub fn validate(&self) -> Check {
        if self.version != VERSION {
            return Err("Unsupported workspace version".into());
        }
        let p = &self.library.profile;
        ProfileOverrides {
            full_name: Some(p.full_name.clone()),
            headline: Some(p.headline.clone()),
            email: Some(p.email.clone()),
            phone: Some(p.phone.clone()),
            location: Some(p.location.clone()),
            links: Some(p.links.clone()),
            summary: Some(p.summary.clone()),
        }
        .validate()?;

        let mut ids = HashSet::new();
        // Library entry ID -> owning section, for checking resume references.
        let mut owners: HashMap<&str, &str> = HashMap::new();
        let mut kinds: HashMap<&str, SectionKind> = HashMap::new();
        for section in &self.library.sections {
            if section.id.is_empty() || !ids.insert(section.id.as_str()) {
                return Err("Library sections require unique IDs".into());
            }
            required("Section title", &section.title, 100)?;
            kinds.insert(&section.id, section.kind);
            for entry in &section.entries {
                if entry.id.is_empty() || !ids.insert(entry.id.as_str()) {
                    return Err("Library entries require unique IDs".into());
                }
                owners.insert(&entry.id, &section.id);
                Overrides::from(&entry.fields)
                    .validate()
                    .map_err(|e| format!("{}: {e}", section.title))?;
            }
        }

        let mut resumes = HashSet::new();
        for resume in &self.resumes {
            if resume.id.is_empty() || !resumes.insert(resume.id.as_str()) {
                return Err("Resumes require unique IDs".into());
            }
            required("Resume name", &resume.name, 120)?;
            let context = |e: String| format!("{}: {e}", resume.name);
            resume.profile.validate().map_err(context)?;
            resume.style.validate().map_err(context)?;
            let mut used = HashSet::new();
            for section in &resume.sections {
                if section.id.is_empty() || !used.insert(section.id.as_str()) {
                    return Err(context("Sections require unique IDs".into()));
                }
                match &section.title {
                    Some(title) => required("Section title", title, 100).map_err(context)?,
                    None if section.detached => {
                        return Err(context("Detached sections require a title".into()))
                    }
                    None => {}
                }
                if !section.detached && kinds.get(section.id.as_str()) != Some(&section.kind) {
                    return Err(context("A section is missing from the library".into()));
                }
                for item in &section.items {
                    if item.id.is_empty() || !used.insert(item.id.as_str()) {
                        return Err(context("Entries require unique IDs".into()));
                    }
                    item.overrides.validate().map_err(context)?;
                    if item.detached {
                        if !item.overrides.is_complete() {
                            return Err(context("Detached entries require full content".into()));
                        }
                    } else if owners.get(item.id.as_str()) != Some(&section.id.as_str()) {
                        return Err(context("An entry is missing from the library".into()));
                    }
                }
            }
        }

        let mut sessions = HashSet::new();
        for session in &self.sessions {
            if session.id.is_empty() || !sessions.insert(session.id.as_str()) {
                return Err("Tailoring sessions require unique IDs".into());
            }
            required("Job title", &session.title, 200)?;
            text("Company", &session.company, 200)?;
            text("Job description", &session.description, 50_000)?;
            for id in [&session.resume_id, &session.result_resume_id]
                .into_iter()
                .flatten()
            {
                if !resumes.contains(id.as_str()) {
                    return Err(format!("{}: its resume no longer exists", session.title));
                }
            }
            for proposal in &session.proposals {
                proposal.fields.validate()?;
            }
        }
        self.settings.default_style.validate()
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    pub fn sample() -> Workspace {
        let mut w = Workspace::default();
        w.library.sections[0].entries.push(Entry {
            id: "job".into(),
            fields: Fields {
                title: "Engineer".into(),
                organization: "Acme".into(),
                bullets: vec!["Shipped it".into()],
                ..Default::default()
            },
        });
        w.resumes.push(Resume {
            id: "r1".into(),
            name: "General".into(),
            created_at: 1,
            updated_at: 1,
            profile: ProfileOverrides::default(),
            sections: vec![ResumeSection {
                id: "experience".into(),
                detached: false,
                kind: SectionKind::Experience,
                title: None,
                included: true,
                locked: false,
                items: vec![ResumeItem {
                    id: "job".into(),
                    detached: false,
                    included: true,
                    locked: false,
                    overrides: Overrides::default(),
                }],
            }],
            style: Style::default(),
        });
        w
    }
    #[test]
    fn default_and_sample_are_valid() {
        Workspace::default().validate().unwrap();
        sample().validate().unwrap();
    }
    #[test]
    fn new_workspaces_have_no_content() {
        let w = Workspace::default();
        assert!(w.resumes.is_empty() && w.sessions.is_empty());
        assert!(w.library.sections.iter().all(|s| s.entries.is_empty()));
    }
    #[test]
    fn entries_require_titles_unique_ids_and_bounded_text() {
        let mut w = sample();
        w.library.sections[0].entries[0].fields.title = " ".into();
        assert!(w.validate().unwrap_err().contains("Title is required"));
        let mut w = sample();
        let copy = w.library.sections[0].entries[0].clone();
        w.library.sections[1].entries.push(copy);
        assert!(w.validate().is_err());
        let mut w = sample();
        w.library.sections[0].entries[0].fields.bullets = vec!["é".repeat(2000)];
        w.validate().unwrap();
        w.library.sections[0].entries[0].fields.bullets = vec!["é".repeat(2001)];
        assert!(w.validate().is_err());
    }
    #[test]
    fn resumes_cannot_reference_missing_entries() {
        let mut w = sample();
        w.library.sections[0].entries.clear();
        assert!(w
            .validate()
            .unwrap_err()
            .contains("missing from the library"));
        // A detached item keeps its content and needs no library entry.
        w.resumes[0].sections[0].items[0].detached = true;
        assert!(w.validate().is_err(), "Partial content is rejected");
        w.resumes[0].sections[0].items[0].overrides = Overrides::from(&Fields {
            title: "Engineer".into(),
            ..Default::default()
        });
        w.validate().unwrap();
    }
    #[test]
    fn style_limits_are_enforced() {
        for change in [
            (|s: &mut Style| s.page_limit = 0) as fn(&mut Style),
            |s| s.margins.left = 0.0,
            |s| s.font_size = f64::NAN,
            |s| s.line_height = 5.0,
            |s| s.accent_color = "red".into(),
        ] {
            let mut w = sample();
            change(&mut w.resumes[0].style);
            assert!(w.validate().is_err());
        }
    }
    #[test]
    fn overrides_only_serialize_changed_fields() {
        let overrides = Overrides {
            title: Some("Lead".into()),
            ..Default::default()
        };
        assert_eq!(
            serde_json::to_string(&overrides).unwrap(),
            r#"{"title":"Lead"}"#
        );
    }
}
