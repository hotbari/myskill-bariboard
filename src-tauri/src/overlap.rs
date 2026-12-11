use anyhow::Result;
use rusqlite::Connection;
use serde::Serialize;
use std::collections::{BTreeMap, HashSet};

pub const THRESHOLD: f64 = 0.35;

#[derive(Serialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OverlapGroup {
    pub members: Vec<String>,
    pub max_similarity: f64,
}

fn bigrams(text: &str) -> HashSet<(char, char)> {
    let normalized: Vec<char> = text
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .collect();
    normalized.windows(2).map(|w| (w[0], w[1])).collect()
}

fn jaccard(x: &HashSet<(char, char)>, y: &HashSet<(char, char)>) -> f64 {
    if x.is_empty() || y.is_empty() {
        return 0.0;
    }
    let both = x.intersection(y).count() as f64;
    both / (x.len() as f64 + y.len() as f64 - both)
}

pub fn similarity(a: &str, b: &str) -> f64 {
    jaccard(&bigrams(a), &bigrams(b))
}

fn find(parent: &mut Vec<usize>, i: usize) -> usize {
    if parent[i] != i {
        let root = find(parent, parent[i]);
        parent[i] = root;
    }
    parent[i]
}

pub fn groups(items: &[(String, String, String)]) -> Vec<OverlapGroup> {
    let mut seen: HashSet<&str> = HashSet::new();
    let kept: Vec<&(String, String, String)> = items
        .iter()
        .filter(|(name, desc, _)| !desc.trim().is_empty() && seen.insert(name.as_str()))
        .collect();
    let sets: Vec<HashSet<(char, char)>> = kept.iter().map(|(_, desc, _)| bigrams(desc)).collect();

    let mut parent: Vec<usize> = (0..kept.len()).collect();
    let mut best: Vec<f64> = vec![0.0; kept.len()];
    for i in 0..kept.len() {
        for j in (i + 1)..kept.len() {
            if kept[i].2 == kept[j].2 {
                continue;
            }
            let sim = jaccard(&sets[i], &sets[j]);
            if sim >= THRESHOLD {
                best[i] = best[i].max(sim);
                best[j] = best[j].max(sim);
                let (a, b) = (find(&mut parent, i), find(&mut parent, j));
                parent[a] = b;
            }
        }
    }

    let mut buckets: BTreeMap<usize, (Vec<String>, f64)> = BTreeMap::new();
    for i in 0..kept.len() {
        let root = find(&mut parent, i);
        let bucket = buckets.entry(root).or_insert((Vec::new(), 0.0));
        bucket.0.push(kept[i].0.clone());
        bucket.1 = bucket.1.max(best[i]);
    }
    let mut out: Vec<OverlapGroup> = buckets
        .into_values()
        .filter(|(members, _)| members.len() > 1)
        .map(|(mut members, max_similarity)| {
            members.sort();
            OverlapGroup { members, max_similarity }
        })
        .collect();
    out.sort_by(|a, b| b.max_similarity.partial_cmp(&a.max_similarity).unwrap_or(std::cmp::Ordering::Equal));
    out
}

pub fn compute(conn: &Connection) -> Result<Vec<OverlapGroup>> {
    let mut st = conn.prepare("SELECT invoke_name, description, content_hash FROM skills ORDER BY invoke_name, path")?;
    let items: Vec<(String, String, String)> = st
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .collect::<rusqlite::Result<_>>()?;
    Ok(groups(&items))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(name: &str, desc: &str, hash: &str) -> (String, String, String) {
        (name.to_string(), desc.to_string(), hash.to_string())
    }

    #[test]
    fn similarity_bounds() {
        assert_eq!(similarity("임원 보고 문서를 쓴다", "임원 보고 문서를 쓴다"), 1.0);
        assert_eq!(similarity("임원  보고\n문서", "임원 보고 문서"), 1.0);
        assert_eq!(similarity("Create PDF files", "create pdf FILES"), 1.0);
        assert!(similarity("임원 보고 문서를 쓴다", "Kubernetes pod restart") < 0.05);
        assert_eq!(similarity("", "abc"), 0.0);
        assert_eq!(similarity("a", "a"), 0.0);
    }

    #[test]
    fn similar_descriptions_group_and_unrelated_do_not() {
        let out = groups(&[
            item("exec-report", "임원 대상 보고 문서를 쓰거나 고칠 때 사용한다", "h1"),
            item("tone-rewrite", "임원 대상 보고 문서의 톤을 고칠 때 사용한다", "h2"),
            item("pdf", "Read, merge and split PDF files", "h3"),
        ]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].members, vec!["exec-report", "tone-rewrite"]);
        assert!(out[0].max_similarity >= THRESHOLD);
    }

    #[test]
    fn chains_merge_into_one_group() {
        let a = "스프레드시트 파일을 읽고 편집하고 차트를 만든다";
        let b = "스프레드시트 파일을 읽고 편집하고 정리한다";
        let c = "문서 파일을 읽고 편집하고 정리한다";
        assert!(similarity(a, b) >= THRESHOLD && similarity(b, c) >= THRESHOLD);
        let out = groups(&[item("a", a, "1"), item("b", b, "2"), item("c", c, "3")]);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].members, vec!["a", "b", "c"]);
    }

    #[test]
    fn empty_descriptions_same_names_and_same_hashes_are_not_compared() {
        let d = "임원 대상 보고 문서를 쓰거나 고칠 때 사용한다";
        assert!(groups(&[item("a", "", "1"), item("b", "", "2")]).is_empty());
        assert!(groups(&[item("p:x", d, "1"), item("p:x", d, "2")]).is_empty());
        assert!(groups(&[item("a", d, "same"), item("b", d, "same")]).is_empty());
    }
}
