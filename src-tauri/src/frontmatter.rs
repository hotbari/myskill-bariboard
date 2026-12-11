#[derive(Debug, Default, PartialEq)]
pub struct Frontmatter {
    pub name: Option<String>,
    pub description: Option<String>,
    pub disable_model_invocation: bool,
    pub user_invocable: Option<bool>,
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    let b = s.as_bytes();
    if b.len() >= 2 && (b[0] == b'"' || b[0] == b'\'') && b[b.len() - 1] == b[0] {
        s[1..s.len() - 1].to_string()
    } else {
        s.to_string()
    }
}

pub fn parse(text: &str) -> Option<Frontmatter> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines = text.lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    let mut block: Vec<&str> = Vec::new();
    let mut closed = false;
    for line in lines {
        if line.trim_end() == "---" {
            closed = true;
            break;
        }
        block.push(line);
    }
    if !closed {
        return None;
    }

    let mut fm = Frontmatter::default();
    let mut i = 0;
    while i < block.len() {
        let line = block[i];
        i += 1;
        let indented = line.starts_with(' ') || line.starts_with('\t');
        if indented || line.trim().is_empty() {
            continue;
        }
        let Some((key, rest)) = line.split_once(':') else { continue };
        let rest = rest.trim();
        let is_block = rest.is_empty() || rest.starts_with('>') || rest.starts_with('|');
        let mut parts: Vec<String> = Vec::new();
        if !is_block {
            parts.push(rest.to_string());
        }
        while i < block.len() {
            let next = block[i];
            if !(next.starts_with(' ') || next.starts_with('\t') || next.trim().is_empty()) {
                break;
            }
            if !next.trim().is_empty() {
                parts.push(next.trim().to_string());
            }
            i += 1;
        }
        let value = unquote(&parts.join(" "));
        match key.trim() {
            "name" => fm.name = Some(value),
            "description" => fm.description = Some(value),
            "disable-model-invocation" => fm.disable_model_invocation = value == "true",
            "user-invocable" => fm.user_invocable = Some(value == "true"),
            _ => {}
        }
    }
    Some(fm)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_basic_fields() {
        let fm = parse("---\nname: deep\ndescription: \"무거운 작업\"\ndisable-model-invocation: true\nuser-invocable: false\n---\nbody").unwrap();
        assert_eq!(fm.name.as_deref(), Some("deep"));
        assert_eq!(fm.description.as_deref(), Some("무거운 작업"));
        assert!(fm.disable_model_invocation);
        assert_eq!(fm.user_invocable, Some(false));
    }

    #[test]
    fn missing_name_is_none() {
        let fm = parse("---\ndescription: only desc\n---\n").unwrap();
        assert_eq!(fm.name, None);
        assert_eq!(fm.user_invocable, None);
    }

    #[test]
    fn folded_and_continued_descriptions_join_with_spaces() {
        let fm = parse("---\ndescription: >\n  first line\n  second line\nname: x\n---\n").unwrap();
        assert_eq!(fm.description.as_deref(), Some("first line second line"));
        let fm = parse("---\ndescription: first\n  second\n---\n").unwrap();
        assert_eq!(fm.description.as_deref(), Some("first second"));
    }

    #[test]
    fn nested_maps_do_not_leak_into_fields() {
        let fm = parse("---\nmetadata:\n  name: inner\nname: outer\n---\n").unwrap();
        assert_eq!(fm.name.as_deref(), Some("outer"));
    }

    #[test]
    fn parses_bom_and_crlf() {
        let fm = parse("\u{feff}---\r\nname: win\r\ndescription: crlf file\r\n---\r\nbody").unwrap();
        assert_eq!(fm.name.as_deref(), Some("win"));
        assert_eq!(fm.description.as_deref(), Some("crlf file"));
    }

    #[test]
    fn no_frontmatter_returns_none() {
        assert_eq!(parse("# Agent: x\nbody"), None);
        assert_eq!(parse("---\nname: never closed\n"), None);
        assert_eq!(parse(""), None);
    }
}
