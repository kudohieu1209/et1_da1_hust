"""Small-corpus BM25 retrieval, including Vietnamese phrase tokens."""
import math
import re
import unicodedata
from collections import Counter

STOP_WORDS = set("của và là có được không cho em mình tôi bạn thì nào gì bao nhiêu trong theo với cần muốn hỏi về tại các những một".split())


def tokenize(text: str) -> list[str]:
    text = unicodedata.normalize("NFC", text).lower()
    text = re.sub(r"\bkt\b", "kỹ thuật", text)
    words = re.findall(r"[^\W_]+", text, flags=re.UNICODE)
    tokens = [word for word in words if word not in STOP_WORDS]
    # Removing linking words also makes "học phí được tính" match "học phí tính".
    phrase_tokens = [f"{left} {right}" for left, right in zip(tokens, tokens[1:])]
    tokens.extend(phrase_tokens)
    return tokens


def prepare_bm25_index(documents: list[str]) -> dict:
    """Tiền tính túi từ, độ dài tài liệu và bảng IDF cho kho văn bản."""
    bags = [Counter(tokenize(document)) for document in documents]
    lengths = [sum(bag.values()) for bag in bags]
    average = sum(lengths) / max(1, len(lengths)) or 1
    frequency = Counter(token for bag in bags for token in bag)
    num_docs = len(bags)
    idf = {
        term: math.log(1 + (num_docs - doc_freq + 0.5) / (doc_freq + 0.5))
        for term, doc_freq in frequency.items()
    }
    return {
        "count": num_docs,
        "bags": bags,
        "lengths": lengths,
        "average": average,
        "idf": idf,
    }


def bm25_scores(query: str, documents: list[str], index: dict | None = None) -> list[float]:
    if index is None or (documents and index.get("count") != len(documents)):
        index = prepare_bm25_index(documents)
    bags = index["bags"]
    lengths = index["lengths"]
    average = index["average"]
    idf_table = index["idf"]
    terms = set(tokenize(query))
    scores = []
    for bag, length in zip(bags, lengths):
        score = 0.0
        for term in terms:
            count = bag.get(term, 0)
            if count:
                score += idf_table[term] * count * 2.5 / (count + 1.5 * (0.25 + 0.75 * length / average))
        scores.append(score)
    return scores
