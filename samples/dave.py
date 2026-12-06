import sys
from collections import defaultdict

def word_frequencies(text):
    """Count how often each word appears."""
    counts = defaultdict(int)
    for word in text.lower().split():
        word = word.strip(".,!?")
        if word:
            counts[word] += 1
    return sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))

if __name__ == "__main__":
    data = sys.stdin.read()
    for w, c in word_frequencies(data)[:10]:
        print(f"{w}: {c}")
