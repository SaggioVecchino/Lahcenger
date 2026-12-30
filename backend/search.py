def _max_typo_distance(query_len: int) -> int:
    """Allow more edits as the query gets longer; short queries stay strict."""
    return max(0, min(3, query_len // 3))


def _best_substring_distance(query: str, username: str, max_distance: int):
    """Return (distance, start) for the closest substring of username.

    Semi-global Damerau-Levenshtein DP: matching may start at any position in
    the username (free prefix) and ends at the best position, in
    O(len(query) * len(username)) time instead of checking every substring.
    """
    m = len(query)
    n = len(username)
    if not m or not n or m > n + max_distance:
        return None

    # Each cell is (edit_distance, substring_start). Row 0 matches the empty
    # query to an empty substring ending at any username position.
    prev2 = None
    prev1 = [(0, j) for j in range(n + 1)]

    for i in range(1, m + 1):
        qi = query[i - 1]
        cur = [(i, 0)] + [None] * n
        for j in range(1, n + 1):
            uj = username[j - 1]
            best = (prev1[j][0] + 1, prev1[j][1])

            candidate = (cur[j - 1][0] + 1, cur[j - 1][1])
            if candidate < best:
                best = candidate

            cost = 0 if qi == uj else 1
            candidate = (prev1[j - 1][0] + cost, prev1[j - 1][1])
            if candidate < best:
                best = candidate

            if (
                i > 1
                and j > 1
                and qi == username[j - 2]
                and query[i - 2] == uj
            ):
                candidate = (prev2[j - 2][0] + 1, prev2[j - 2][1])
                if candidate < best:
                    best = candidate

            cur[j] = best
        prev2 = prev1
        prev1 = cur

    best_distance, best_start = min(prev1[1:])
    if best_distance <= max_distance:
        return best_distance, best_start
    return None


def rank_user_matches(users, query: str, limit: int = 50):
    """Rank (id, username) pairs from closest match to farthest.

    Ordering: exact match, prefix match, substring match (earlier position
    first), then typo-tolerant matches ordered by edit distance. Ties fall
    back to shorter usernames and then alphabetical order.
    """
    q = query.casefold()
    if not q:
        return []
    max_typo = _max_typo_distance(len(q))
    scored = []

    for user_id, username in users:
        if not username:
            continue
        normalized = username.casefold()

        if normalized == q:
            category, distance, position = 0, 0, 0
        else:
            position = normalized.find(q)
            if position != -1:
                category = 1 if position == 0 else 2
                distance = 0
            else:
                if max_typo == 0:
                    continue
                fuzzy = _best_substring_distance(q, normalized, max_typo)
                if fuzzy is None:
                    continue
                distance, position = fuzzy
                category = 3

        key = (category, distance, position, len(normalized), normalized)
        scored.append((key, user_id, username))

    scored.sort(key=lambda item: item[0])
    return [(user_id, username) for _, user_id, username in scored[:limit]]
