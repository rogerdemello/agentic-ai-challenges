import json
import re
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

from .agents import keywords


def clean(text: str) -> str:
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", text)).split())


def fetch(endpoint: str, params: dict) -> dict:
    request = Request(f"{endpoint}?{urlencode(params)}", headers={
        "User-Agent": "AgenticChallengeLab/1.0 (educational research demo)",
        "Accept": "application/json",
    })
    with urlopen(request, timeout=7) as response:
        return json.load(response)


def wikipedia(query: str) -> list[dict]:
    response = fetch("https://en.wikipedia.org/w/rest.php/v1/search/page", {"q": query, "limit": 5})
    return [{
        "title": item["title"],
        "url": "https://en.wikipedia.org/wiki/" + quote(item["key"], safe=""),
        "excerpt": clean(item.get("excerpt") or item.get("description") or ""),
        "provider": "Wikipedia",
        "detail": "Encyclopedia excerpt",
    } for item in response["pages"]]


def crossref(query: str) -> list[dict]:
    response = fetch("https://api.crossref.org/works", {
        "query.bibliographic": query, "rows": 6, "select": "DOI,title,abstract,published,container-title",
    })
    results = []
    for item in response["message"]["items"]:
        if not item.get("title") or not item.get("DOI"):
            continue
        published = item.get("published", {}).get("date-parts", [[]])[0]
        journal = next(iter(item.get("container-title", [])), "")
        abstract = clean(item.get("abstract") or "")
        results.append({
            "title": clean(item["title"][0]),
            "url": "https://doi.org/" + quote(item["DOI"], safe="/"),
            "excerpt": abstract[:850],
            "provider": "Crossref",
            "detail": " · ".join(filter(None, [journal, str(published[0]) if published else "",
                                              "Abstract excerpt" if abstract else "Bibliographic lead"])),
        })
    return results


def research(question: str) -> dict:
    terms = keywords(question) - {"explain", "research", "compare", "provide", "summarize", "overview"}
    if not terms:
        raise ValueError("Enter a research topic with a subject or keywords.")
    simplified = " ".join(dict.fromkeys(word for word in re.findall(r"\b\w+\b", question) if word.casefold() in terms))
    attempts, results, errors = [], {}, {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        for query in dict.fromkeys([simplified, " ".join(simplified.split()[:3])]):
            attempts.append(query)
            searches = {pool.submit(search, query): search.__name__ for search in (wikipedia, crossref)}
            for future, provider in searches.items():
                try:
                    for source in future.result():
                        title_terms = keywords(source["title"])
                        text_terms = keywords(source["excerpt"])
                        score = 3 * len(terms & title_terms) + len(terms & text_terms)
                        if score:
                            results[source["url"]] = (score, source)
                except (OSError, ValueError, KeyError, TypeError):
                    errors[provider] = f"{provider.title()} could not return results for one of the queries."
            if len(results) >= 5 and len({source["provider"] for _, source in results.values()}) == 2:
                break

    ranked = sorted(results.values(), key=lambda result: result[0], reverse=True)
    sources = []
    for provider in ("Wikipedia", "Crossref"):
        sources.extend([source for _, source in ranked if source["provider"] == provider][:4])
    for number, source in enumerate(sources, start=1):
        source["id"] = number

    observations = []
    for source in sources:
        if source["excerpt"]:
            observations.append({"text": source["excerpt"], "references": [source["id"]]})
    themes = []
    for term in simplified.casefold().split():
        references = [source["id"] for source in sources if source["excerpt"]
                      and term in keywords(source["title"] + " " + source["excerpt"])]
        if len(references) > 1:
            themes.append({"term": term, "references": references})

    leads = sum(not source["excerpt"] for source in sources)
    return {"question": question, "queries": attempts, "sources": sources, "observations": observations,
            "themes": themes, "limitations": [
                f"{leads} source(s) supplied bibliographic metadata only. Open the full publication to verify its findings.",
                "The report uses indexed excerpts. Read the linked sources for context and methods.",
                *errors.values(),
            ] + ([] if sources else ["No matching sources were returned. Try more specific keywords."])}
