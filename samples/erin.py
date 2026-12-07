import sys
from collections import defaultdict

def freq(s):
    table = defaultdict(int)
    for token in s.lower().split():
        token = token.strip(";:?!")
        if token:
            table[token] += 1
    return sorted(table.items(), key=lambda p: (-p[1], p[0]))

if __name__ == "__main__":
    inp = sys.stdin.read()
    for a, b in freq(inp)[:20]:
        print(f"{a} -> {b}")
