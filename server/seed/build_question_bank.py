"""
Builds server/seed/globalQuestions.json for the global TILA DSA bank.

Each problem has a Python reference solution and test inputs. Expected outputs are
produced by RUNNING the reference solution, so they are always consistent with it.
The first two tests become visible samples; the rest are hidden.

Run:  py server/seed/build_question_bank.py
Then: cd server && npm run seed:questions
"""
import json
import os
import random
import subprocess
import sys
import textwrap

random.seed(42)
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "globalQuestions.json")


def arr(xs):
    return " ".join(map(str, xs))


def rand_list(n, lo, hi):
    return [random.randint(lo, hi) for _ in range(n)]


P = []


def problem(**kw):
    kw["solution"] = textwrap.dedent(kw["solution"]).strip() + "\n"
    P.append(kw)


# ---------------- Arrays ----------------
problem(
    slug="DSA_ARRAY_001", title="Maximum Subarray Sum", topic="Arrays", subtopic="Kadane's algorithm",
    difficulty="Medium", tags=["Amazon", "Microsoft", "TCS"],
    statement="Given an array of N integers, find the largest possible sum of a non-empty contiguous subarray.",
    inputFormat="First line: N. Second line: N space-separated integers.",
    outputFormat="Print the maximum subarray sum.",
    constraints="1 <= N <= 10^5\n-10^4 <= A[i] <= 10^4",
    hints=["Track the best sum of a subarray ending at the current index.", "If the running sum becomes worse than the current element alone, restart."],
    editorial="Kadane's algorithm: cur = max(a[i], cur + a[i]); best = max(best, cur). One pass, O(N) time, O(1) space.",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); a = list(map(int, d[1:1+n]))
    best = cur = a[0]
    for x in a[1:]:
        cur = max(x, cur + x)
        best = max(best, cur)
    print(best)
    """,
    inputs=["9\n-2 1 -3 4 -1 2 1 -5 4\n", "1\n5\n", "4\n-3 -1 -7 -2\n", "5\n1 2 3 4 5\n", "6\n2 -8 3 -2 4 -10\n",
            (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(2000, -10000, 10000))],
)
problem(
    slug="DSA_ARRAY_002", title="Rotate Array Right", topic="Arrays", subtopic="Rotation",
    difficulty="Easy", tags=["Infosys", "Wipro"],
    statement="Rotate an array of N integers to the right by K steps and print the result.",
    inputFormat="First line: N and K. Second line: N space-separated integers.",
    outputFormat="Print the rotated array, space-separated.",
    constraints="1 <= N <= 10^5\n0 <= K <= 10^9",
    hints=["Rotating by N steps gives the same array. Use K mod N."],
    editorial="Let k = K mod N. The answer is the last k elements followed by the first N-k elements. The in-place version reverses the whole array, then the first k and the remaining N-k elements.",
    time="O(N)", space="O(1) in-place",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, k = int(d[0]), int(d[1]); a = d[2:2+n]
    k %= n
    print(" ".join(a[n-k:] + a[:n-k]))
    """,
    inputs=["7 3\n1 2 3 4 5 6 7\n", "3 0\n10 20 30\n", "1 5\n42\n", "4 4\n1 2 3 4\n", "5 1000000000\n1 2 3 4 5\n",
            (lambda a: f"{len(a)} 12345\n{arr(a)}\n")(rand_list(500, -1000, 1000))],
)

# ---------------- Strings ----------------
problem(
    slug="DSA_STRING_001", title="Valid Palindrome", topic="Strings", subtopic="Two pointers on strings",
    difficulty="Easy", tags=["Meta", "Accenture"],
    statement="A phrase is a palindrome if, after converting all letters to lowercase and removing every non-alphanumeric character, it reads the same forwards and backwards. Given one line of text, decide whether it is a palindrome.",
    inputFormat="A single line of text (may contain spaces and punctuation).",
    outputFormat="Print YES if it is a palindrome, otherwise NO.",
    constraints="1 <= length <= 2*10^5",
    hints=["Filter the characters first, or move two pointers inward and skip non-alphanumeric characters."],
    editorial="Keep only alphanumeric characters in lowercase and compare the string with its reverse, or use two pointers from both ends.",
    time="O(N)", space="O(1) with two pointers",
    solution="""
    import sys
    s = sys.stdin.read().rstrip("\\n")
    t = [c.lower() for c in s if c.isalnum()]
    print("YES" if t == t[::-1] else "NO")
    """,
    inputs=["A man, a plan, a canal: Panama\n", "race a car\n", " \n", "No 'x' in Nixon\n", "ab\n", "Was it a car or a cat I saw?\n"],
)
problem(
    slug="DSA_STRING_002", title="Longest Common Prefix", topic="Strings", subtopic="Prefix comparison",
    difficulty="Easy", tags=["Google", "Cognizant"],
    statement="Given N lowercase words, print the longest prefix shared by all of them. If there is no common prefix, print -1.",
    inputFormat="First line: N. Next line: N space-separated words.",
    outputFormat="Print the longest common prefix, or -1.",
    constraints="1 <= N <= 200\n1 <= length of each word <= 200",
    hints=["Sort the words; only the first and last need comparing."],
    editorial="After sorting, the common prefix of the whole list equals the common prefix of the lexicographically smallest and largest words.",
    time="O(N * L log N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); w = sorted(d[1:1+n])
    a, b = w[0], w[-1]
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    print(a[:i] if i else -1)
    """,
    inputs=["3\nflower flow flight\n", "3\ndog racecar car\n", "1\nalone\n", "4\ninterview internet interval internal\n", "2\nabc abc\n", "3\na ab abc\n"],
)

# ---------------- Searching and Sorting ----------------
problem(
    slug="DSA_SORT_001", title="Binary Search", topic="Searching and Sorting", subtopic="Binary search",
    difficulty="Easy", tags=["TCS", "Capgemini"],
    statement="Given a sorted array of N distinct integers and a target value, print the 0-based index of the target, or -1 if it is not present.",
    inputFormat="First line: N and target. Second line: N sorted distinct integers.",
    outputFormat="Print the index or -1.",
    constraints="1 <= N <= 10^5\n-10^9 <= A[i], target <= 10^9",
    hints=["Compare with the middle element and discard half of the range each step."],
    editorial="Standard binary search on [lo, hi]. Each comparison halves the range, giving O(log N).",
    time="O(log N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, t = int(d[0]), int(d[1]); a = list(map(int, d[2:2+n]))
    lo, hi = 0, n - 1
    ans = -1
    while lo <= hi:
        m = (lo + hi) // 2
        if a[m] == t:
            ans = m; break
        if a[m] < t: lo = m + 1
        else: hi = m - 1
    print(ans)
    """,
    inputs=["6 9\n-1 0 3 5 9 12\n", "6 2\n-1 0 3 5 9 12\n", "1 7\n7\n", "5 1\n1 3 5 7 9\n", "5 9\n1 3 5 7 9\n",
            (lambda a: f"{len(a)} {a[777]}\n{arr(a)}\n")(sorted(random.sample(range(-100000, 100000), 3000)))],
)
problem(
    slug="DSA_SORT_002", title="Count Inversions", topic="Searching and Sorting", subtopic="Merge sort",
    difficulty="Hard", tags=["Flipkart", "Adobe"],
    statement="An inversion is a pair of indices (i, j) with i < j and A[i] > A[j]. Count the inversions in the array.",
    inputFormat="First line: N. Second line: N integers.",
    outputFormat="Print the number of inversions.",
    constraints="1 <= N <= 10^5\n-10^9 <= A[i] <= 10^9",
    hints=["A brute-force double loop is O(N^2) and too slow for 10^5.", "While merging two sorted halves, every element taken from the right half forms inversions with all remaining elements of the left half."],
    editorial="Modified merge sort: when right[j] < left[i], add (len(left) - i) to the count. O(N log N).",
    time="O(N log N)", space="O(N)",
    solution="""
    import sys
    sys.setrecursionlimit(10000)
    d = sys.stdin.read().split()
    n = int(d[0]); a = list(map(int, d[1:1+n]))
    def sort(x):
        if len(x) <= 1: return x, 0
        m = len(x) // 2
        l, c1 = sort(x[:m]); r, c2 = sort(x[m:])
        out = []; i = j = 0; c = c1 + c2
        while i < len(l) and j < len(r):
            if r[j] < l[i]:
                out.append(r[j]); j += 1; c += len(l) - i
            else:
                out.append(l[i]); i += 1
        out += l[i:]; out += r[j:]
        return out, c
    print(sort(a)[1])
    """,
    inputs=["5\n2 4 1 3 5\n", "4\n1 2 3 4\n", "4\n4 3 2 1\n", "1\n10\n", "6\n3 3 3 1 1 1\n",
            (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(3000, -1000000, 1000000))],
)

# ---------------- Hashing ----------------
problem(
    slug="DSA_HASH_001", title="Two Sum", topic="Hashing", subtopic="Hash map lookup",
    difficulty="Easy", tags=["Amazon", "Google", "Infosys"],
    statement="Given N integers and a target, find two different indices i < j such that A[i] + A[j] = target. Exactly one valid pair exists.",
    inputFormat="First line: N and target. Second line: N integers.",
    outputFormat="Print i and j (0-based), separated by a space.",
    constraints="2 <= N <= 10^5\n-10^9 <= A[i], target <= 10^9\nExactly one answer exists.",
    hints=["For each element, the partner you need is target - A[j]. Have you already seen it?"],
    editorial="Scan left to right keeping a map value -> index. For A[j], if target - A[j] is in the map, print that index and j.",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, t = int(d[0]), int(d[1]); a = list(map(int, d[2:2+n]))
    seen = {}
    for j, x in enumerate(a):
        if t - x in seen:
            print(seen[t - x], j); break
        seen[x] = j
    """,
    inputs=["4 9\n2 7 11 15\n", "3 6\n3 2 4\n", "2 6\n3 3\n", "5 -8\n-1 -2 -3 -4 -5\n", "6 0\n1 5 -3 8 3 9\n", "4 10\n0 4 10 6\n"],
)
problem(
    slug="DSA_HASH_002", title="Longest Consecutive Sequence", topic="Hashing", subtopic="Hash set",
    difficulty="Medium", tags=["Microsoft", "Zoho"],
    statement="Given N integers (unsorted, may repeat), find the length of the longest run of consecutive integer values that all appear in the array.",
    inputFormat="First line: N. Second line: N integers.",
    outputFormat="Print the length of the longest consecutive sequence.",
    constraints="1 <= N <= 10^5\n-10^9 <= A[i] <= 10^9",
    hints=["Put everything in a set.", "Only start counting from numbers x where x-1 is not in the set."],
    editorial="With a hash set, each sequence is walked exactly once from its smallest element, so the total work is O(N).",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); s = set(map(int, d[1:1+n]))
    best = 0
    for x in s:
        if x - 1 not in s:
            y = x
            while y + 1 in s: y += 1
            best = max(best, y - x + 1)
    print(best)
    """,
    inputs=["6\n100 4 200 1 3 2\n", "10\n0 3 7 2 5 8 4 6 0 1\n", "1\n5\n", "5\n1 1 1 1 1\n", "6\n-3 -2 -1 10 11 12\n",
            (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(3000, 0, 5000))],
)

# ---------------- Two Pointers ----------------
problem(
    slug="DSA_TP_001", title="Remove Duplicates from Sorted Array", topic="Two Pointers", subtopic="Read/write pointers",
    difficulty="Easy", tags=["Wipro", "HCL"],
    statement="Given a sorted array, remove the duplicates so each value appears once. Print the number of unique values on the first line and the unique values on the second line.",
    inputFormat="First line: N. Second line: N sorted integers.",
    outputFormat="Line 1: count of unique values. Line 2: the unique values, space-separated.",
    constraints="1 <= N <= 10^5",
    hints=["Keep a write pointer; copy an element only when it differs from the last written one."],
    editorial="Two pointers: i reads, w writes. When a[i] != a[w-1], write it. O(N) time, O(1) extra space.",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); a = list(map(int, d[1:1+n]))
    out = [a[0]]
    for x in a[1:]:
        if x != out[-1]: out.append(x)
    print(len(out)); print(" ".join(map(str, out)))
    """,
    inputs=["3\n1 1 2\n", "10\n0 0 1 1 1 2 2 3 3 4\n", "1\n7\n", "4\n5 5 5 5\n", "5\n-2 -1 0 1 2\n",
            (lambda a: f"{len(a)}\n{arr(a)}\n")(sorted(rand_list(1000, 0, 300)))],
)
problem(
    slug="DSA_TP_002", title="Container With Most Water", topic="Two Pointers", subtopic="Opposite-end pointers",
    difficulty="Medium", tags=["Amazon", "Adobe"],
    statement="N vertical lines have heights H[0..N-1]. Choose two lines that, together with the x-axis, hold the most water. The amount is min(H[i], H[j]) * (j - i). Print the maximum amount.",
    inputFormat="First line: N. Second line: N heights.",
    outputFormat="Print the maximum water that can be held.",
    constraints="2 <= N <= 10^5\n0 <= H[i] <= 10^4",
    hints=["Start with the widest container.", "Moving the taller line inward can never help. Move the shorter one."],
    editorial="Two pointers at both ends; record the area, then move the pointer at the shorter line. O(N).",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); h = list(map(int, d[1:1+n]))
    i, j, best = 0, n - 1, 0
    while i < j:
        best = max(best, min(h[i], h[j]) * (j - i))
        if h[i] < h[j]: i += 1
        else: j -= 1
    print(best)
    """,
    inputs=["9\n1 8 6 2 5 4 8 3 7\n", "2\n1 1\n", "5\n4 3 2 1 4\n", "3\n1 2 1\n", "4\n0 0 0 0\n",
            (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(3000, 0, 10000))],
)

# ---------------- Sliding Window ----------------
problem(
    slug="DSA_SW_001", title="Maximum Sum of K Consecutive Elements", topic="Sliding Window", subtopic="Fixed window",
    difficulty="Easy", tags=["TCS", "Cognizant"],
    statement="Given N integers and a window size K, print the maximum sum of any K consecutive elements.",
    inputFormat="First line: N and K. Second line: N integers.",
    outputFormat="Print the maximum window sum.",
    constraints="1 <= K <= N <= 10^5\n-10^4 <= A[i] <= 10^4",
    hints=["When the window slides by one, add the new element and subtract the one that left."],
    editorial="Compute the first window, then update the sum in O(1) per step.",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, k = int(d[0]), int(d[1]); a = list(map(int, d[2:2+n]))
    s = sum(a[:k]); best = s
    for i in range(k, n):
        s += a[i] - a[i-k]
        best = max(best, s)
    print(best)
    """,
    inputs=["6 3\n2 1 5 1 3 2\n", "5 2\n2 3 4 1 5\n", "1 1\n-5\n", "4 4\n1 2 3 4\n", "5 2\n-1 -2 -3 -4 -5\n",
            (lambda a: f"{len(a)} 50\n{arr(a)}\n")(rand_list(3000, -10000, 10000))],
)
problem(
    slug="DSA_SW_002", title="Longest Substring Without Repeating Characters", topic="Sliding Window", subtopic="Variable window",
    difficulty="Medium", tags=["Amazon", "Microsoft", "Uber"],
    statement="Given a string of lowercase letters, find the length of the longest substring that contains no repeated characters.",
    inputFormat="A single line containing the string.",
    outputFormat="Print the length.",
    constraints="1 <= length <= 10^5",
    hints=["Keep a window [left, right] with unique characters.", "Remember the last index of each character to jump left forward."],
    editorial="Track last-seen positions. When s[r] was seen at or after left, move left to last[s[r]] + 1. Answer is the max window length.",
    time="O(N)", space="O(alphabet)",
    solution="""
    import sys
    s = sys.stdin.read().strip()
    last = {}; left = best = 0
    for r, c in enumerate(s):
        if c in last and last[c] >= left:
            left = last[c] + 1
        last[c] = r
        best = max(best, r - left + 1)
    print(best)
    """,
    inputs=["abcabcbb\n", "bbbbb\n", "pwwkew\n", "a\n", "abcdefghijklmnopqrstuvwxyz\n", "".join(random.choice("abcde") for _ in range(5000)) + "\n"],
)

# ---------------- Linked Lists ----------------
problem(
    slug="DSA_LL_001", title="Reverse a Linked List", topic="Linked Lists", subtopic="Pointer reversal",
    difficulty="Easy", tags=["Infosys", "Amazon"],
    statement="Build a singly linked list from the N given values (in order), reverse it, and print the values of the reversed list.",
    inputFormat="First line: N. Second line: N integers.",
    outputFormat="Print the reversed list values, space-separated.",
    constraints="1 <= N <= 10^5",
    hints=["Walk the list keeping prev, current and next pointers."],
    editorial="Iteratively point each node's next to the previous node. O(N) time, O(1) extra space.",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0])
    print(" ".join(reversed(d[1:1+n])))
    """,
    inputs=["5\n1 2 3 4 5\n", "2\n1 2\n", "1\n9\n", "4\n-1 0 -1 0\n", "6\n10 20 30 40 50 60\n", (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(1000, -100, 100))],
)
problem(
    slug="DSA_LL_002", title="Merge Two Sorted Lists", topic="Linked Lists", subtopic="Merging",
    difficulty="Easy", tags=["Microsoft", "Zoho"],
    statement="Two singly linked lists are sorted in non-decreasing order. Merge them into one sorted list and print it.",
    inputFormat="First line: N and M. Second line: N integers (list 1). Third line: M integers (list 2). An empty list is given as an empty line.",
    outputFormat="Print the merged list, space-separated.",
    constraints="0 <= N, M <= 10^5, N + M >= 1",
    hints=["Use a dummy head node and always attach the smaller current node."],
    editorial="Standard merge with a dummy node; append whatever remains at the end.",
    time="O(N + M)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, m = int(d[0]), int(d[1])
    a = list(map(int, d[2:2+n])); b = list(map(int, d[2+n:2+n+m]))
    i = j = 0; out = []
    while i < n and j < m:
        if a[i] <= b[j]: out.append(a[i]); i += 1
        else: out.append(b[j]); j += 1
    out += a[i:]; out += b[j:]
    print(" ".join(map(str, out)))
    """,
    inputs=["3 3\n1 2 4\n1 3 4\n", "0 1\n\n0\n", "2 0\n5 6\n\n", "4 2\n1 5 9 13\n2 3\n", "3 3\n1 1 1\n1 1 1\n",
            (lambda a, b: f"{len(a)} {len(b)}\n{arr(a)}\n{arr(b)}\n")(sorted(rand_list(500, 0, 1000)), sorted(rand_list(700, 0, 1000)))],
)

# ---------------- Stacks and Queues ----------------
problem(
    slug="DSA_STACK_001", title="Balanced Brackets", topic="Stacks and Queues", subtopic="Stack matching",
    difficulty="Easy", tags=["Amazon", "TCS", "Wipro"],
    statement="Given a string of the characters ()[]{}, decide whether the brackets are balanced: every opener is closed by the same type, in the correct order.",
    inputFormat="A single line containing the bracket string.",
    outputFormat="Print YES or NO.",
    constraints="1 <= length <= 10^5",
    hints=["Push openers on a stack; a closer must match the top."],
    editorial="Scan once with a stack. Fail on mismatch or an empty stack; succeed if the stack is empty at the end.",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    s = sys.stdin.read().strip()
    pair = {')': '(', ']': '[', '}': '{'}
    st = []; ok = True
    for c in s:
        if c in '([{': st.append(c)
        elif c in pair:
            if not st or st.pop() != pair[c]: ok = False; break
    print("YES" if ok and not st else "NO")
    """,
    inputs=["()[]{}\n", "([)]\n", "{[]}\n", "(((\n", "]\n", "{[()()]}[]\n"],
)
problem(
    slug="DSA_STACK_002", title="Next Greater Element", topic="Stacks and Queues", subtopic="Monotonic stack",
    difficulty="Medium", tags=["Flipkart", "Samsung"],
    statement="For each element of the array, print the first element to its right that is strictly greater. Print -1 if there is none.",
    inputFormat="First line: N. Second line: N integers.",
    outputFormat="Print N values, space-separated.",
    constraints="1 <= N <= 10^5",
    hints=["Process from right to left with a stack of candidates.", "Pop every candidate that is not greater than the current element."],
    editorial="A monotonic decreasing stack gives each answer in amortised O(1), O(N) total.",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); a = list(map(int, d[1:1+n]))
    res = [-1] * n; st = []
    for i in range(n - 1, -1, -1):
        while st and st[-1] <= a[i]: st.pop()
        if st: res[i] = st[-1]
        st.append(a[i])
    print(" ".join(map(str, res)))
    """,
    inputs=["4\n4 5 2 25\n", "4\n13 7 6 12\n", "1\n3\n", "5\n1 2 3 4 5\n", "5\n5 4 3 2 1\n", (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(2000, 0, 1000))],
)

# ---------------- Binary Trees ----------------
TREE_INPUT = "First line: N (number of entries). Second line: N values giving the tree in level order, where -1 means an empty child."
problem(
    slug="DSA_BT_001", title="Height of a Binary Tree", topic="Binary Trees", subtopic="DFS",
    difficulty="Easy", tags=["Amazon", "Accenture"],
    statement="Print the height of the binary tree: the number of nodes on the longest path from the root down to a leaf. An empty tree has height 0.",
    inputFormat=TREE_INPUT, outputFormat="Print the height.",
    constraints="0 <= N <= 10^4\nNode values are non-negative.",
    hints=["height(node) = 1 + max(height(left), height(right))."],
    editorial="Build the tree from the level-order list with a queue, then compute height recursively or with BFS level counting.",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    from collections import deque
    d = sys.stdin.read().split()
    n = int(d[0]); v = list(map(int, d[1:1+n]))
    if not v or v[0] == -1:
        print(0); sys.exit()
    # BFS levels directly on the level-order list
    left = {}; right = {}
    q = deque([0]); i = 1
    while q and i < n:
        p = q.popleft()
        if i < n and v[i] != -1: left[p] = i; q.append(i)
        i += 1
        if i < n and v[i] != -1: right[p] = i; q.append(i)
        i += 1
    h = 0; level = [0]
    while level:
        h += 1
        nxt = []
        for p in level:
            if p in left: nxt.append(left[p])
            if p in right: nxt.append(right[p])
        level = nxt
    print(h)
    """,
    inputs=["7\n3 9 20 -1 -1 15 7\n", "3\n1 -1 2\n", "1\n5\n", "0\n\n", "9\n1 2 -1 3 -1 4 -1 5 -1\n", "15\n1 2 3 4 5 6 7 8 9 10 11 12 13 14 15\n"],
)
problem(
    slug="DSA_BT_002", title="Level Order Traversal", topic="Binary Trees", subtopic="BFS",
    difficulty="Medium", tags=["Microsoft", "Amazon"],
    statement="Print the node values of the binary tree level by level, each level on its own line, left to right.",
    inputFormat=TREE_INPUT, outputFormat="One line per level with values separated by spaces. Print nothing for an empty tree.",
    constraints="0 <= N <= 10^4",
    hints=["Use a queue; process one level's worth of nodes at a time."],
    editorial="Breadth-first search where each iteration drains the current queue size.",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    from collections import deque
    d = sys.stdin.read().split()
    n = int(d[0]); v = list(map(int, d[1:1+n]))
    if not v or v[0] == -1: sys.exit()
    left = {}; right = {}
    q = deque([0]); i = 1
    while q and i < n:
        p = q.popleft()
        if i < n and v[i] != -1: left[p] = i; q.append(i)
        i += 1
        if i < n and v[i] != -1: right[p] = i; q.append(i)
        i += 1
    level = [0]
    while level:
        print(" ".join(str(v[p]) for p in level))
        nxt = []
        for p in level:
            if p in left: nxt.append(left[p])
            if p in right: nxt.append(right[p])
        level = nxt
    """,
    inputs=["7\n3 9 20 -1 -1 15 7\n", "1\n1\n", "5\n1 2 3 4 5\n", "3\n1 -1 2\n", "11\n10 5 15 3 7 -1 18 1 -1 6 8\n", "7\n1 2 3 4 5 6 7\n"],
)

# ---------------- Binary Search Trees ----------------
problem(
    slug="DSA_BST_001", title="Validate Binary Search Tree", topic="Binary Search Trees", subtopic="Range checks",
    difficulty="Medium", tags=["Amazon", "Bloomberg"],
    statement="Decide whether the binary tree is a valid BST: for every node, all values in its left subtree are strictly smaller and all values in its right subtree are strictly larger.",
    inputFormat=TREE_INPUT, outputFormat="Print YES or NO. An empty tree is a valid BST.",
    constraints="0 <= N <= 10^4\nValues are between 0 and 10^9.",
    hints=["Checking only a node and its direct children is not enough.", "Pass down the allowed (low, high) range."],
    editorial="DFS with bounds: the left child gets (low, node), the right child gets (node, high). An in-order traversal must also be strictly increasing.",
    time="O(N)", space="O(N)",
    solution="""
    import sys
    from collections import deque
    d = sys.stdin.read().split()
    n = int(d[0]); v = list(map(int, d[1:1+n]))
    if not v or v[0] == -1:
        print("YES"); sys.exit()
    left = {}; right = {}
    q = deque([0]); i = 1
    while q and i < n:
        p = q.popleft()
        if i < n and v[i] != -1: left[p] = i; q.append(i)
        i += 1
        if i < n and v[i] != -1: right[p] = i; q.append(i)
        i += 1
    ok = True
    st = [(0, float('-inf'), float('inf'))]
    while st:
        p, lo, hi = st.pop()
        if not (lo < v[p] < hi): ok = False; break
        if p in left: st.append((left[p], lo, v[p]))
        if p in right: st.append((right[p], v[p], hi))
    print("YES" if ok else "NO")
    """,
    inputs=["3\n2 1 3\n", "7\n5 1 4 -1 -1 3 6\n", "7\n5 4 6 -1 -1 3 7\n", "0\n\n", "3\n2 2 2\n", "7\n8 4 12 2 6 10 14\n"],
)
problem(
    slug="DSA_BST_002", title="Kth Smallest in a BST", topic="Binary Search Trees", subtopic="In-order traversal",
    difficulty="Medium", tags=["Google", "Oracle"],
    statement="Insert N distinct integers, in the given order, into an empty BST. Print the K-th smallest value in the tree.",
    inputFormat="First line: N and K. Second line: N distinct integers in insertion order.",
    outputFormat="Print the K-th smallest value.",
    constraints="1 <= K <= N <= 10^4",
    hints=["An in-order traversal of a BST visits values in sorted order."],
    editorial="Do an in-order traversal and stop at the K-th visited node. O(H + K) with an explicit stack.",
    time="O(H + K)", space="O(H)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, k = int(d[0]), int(d[1])
    print(sorted(map(int, d[2:2+n]))[k-1])
    """,
    inputs=["4 1\n3 1 4 2\n", "6 3\n5 3 6 2 4 1\n", "1 1\n42\n", "5 5\n10 20 30 40 50\n", "7 4\n50 30 70 20 40 60 80\n",
            (lambda a: f"{len(a)} 250\n{arr(a)}\n")(random.sample(range(1, 100000), 1000))],
)

# ---------------- Heaps ----------------
problem(
    slug="DSA_HEAP_001", title="Kth Largest Element", topic="Heaps", subtopic="Min-heap of size K",
    difficulty="Medium", tags=["Amazon", "Meta"],
    statement="Print the K-th largest element of the array (counting duplicates).",
    inputFormat="First line: N and K. Second line: N integers.",
    outputFormat="Print the K-th largest value.",
    constraints="1 <= K <= N <= 10^5",
    hints=["Keep a min-heap of the K largest values seen so far."],
    editorial="Push each value into a min-heap and pop whenever its size exceeds K. The heap top is the answer. O(N log K).",
    time="O(N log K)", space="O(K)",
    solution="""
    import sys, heapq
    d = sys.stdin.read().split()
    n, k = int(d[0]), int(d[1]); a = list(map(int, d[2:2+n]))
    h = []
    for x in a:
        heapq.heappush(h, x)
        if len(h) > k: heapq.heappop(h)
    print(h[0])
    """,
    inputs=["6 2\n3 2 1 5 6 4\n", "9 4\n3 2 3 1 2 4 5 5 6\n", "1 1\n-7\n", "5 5\n9 8 7 6 5\n", "4 2\n1 1 1 1\n", (lambda a: f"{len(a)} 100\n{arr(a)}\n")(rand_list(3000, -100000, 100000))],
)
problem(
    slug="DSA_HEAP_002", title="Minimum Cost to Connect Ropes", topic="Heaps", subtopic="Greedy with heap",
    difficulty="Medium", tags=["Amazon", "Paytm"],
    statement="You have N ropes with given lengths. Joining two ropes of lengths a and b costs a + b and produces a rope of length a + b. Print the minimum total cost to join all ropes into one.",
    inputFormat="First line: N. Second line: N lengths.",
    outputFormat="Print the minimum cost (0 if N = 1).",
    constraints="1 <= N <= 10^5\n1 <= length <= 10^4",
    hints=["Always join the two shortest ropes."],
    editorial="Huffman-style greedy with a min-heap: pop two smallest, add their sum to the cost, push the sum back.",
    time="O(N log N)", space="O(N)",
    solution="""
    import sys, heapq
    d = sys.stdin.read().split()
    n = int(d[0]); h = list(map(int, d[1:1+n])); heapq.heapify(h)
    cost = 0
    while len(h) > 1:
        a = heapq.heappop(h); b = heapq.heappop(h)
        cost += a + b; heapq.heappush(h, a + b)
    print(cost)
    """,
    inputs=["4\n4 3 2 6\n", "1\n10\n", "3\n1 1 1\n", "5\n5 4 3 2 1\n", "2\n100 200\n", (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(2000, 1, 10000))],
)

# ---------------- Recursion and Backtracking ----------------
problem(
    slug="DSA_RB_001", title="Count Subsets With Given Sum", topic="Recursion and Backtracking", subtopic="Include / exclude",
    difficulty="Medium", tags=["Samsung", "Zoho"],
    statement="Given N positive integers and a target S, count the subsets (choices of indices) whose elements add up to exactly S. The empty subset counts when S = 0.",
    inputFormat="First line: N and S. Second line: N positive integers.",
    outputFormat="Print the number of subsets.",
    constraints="1 <= N <= 20\n0 <= S <= 10^6",
    hints=["For each element you either take it or skip it: 2^N choices."],
    editorial="Recursive include/exclude over indices, pruning when the running sum exceeds S. A DP over sums also works.",
    time="O(2^N)", space="O(N)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, s = int(d[0]), int(d[1]); a = list(map(int, d[2:2+n]))
    ways = {0: 1}
    for x in a:
        nw = dict(ways)
        for t, c in ways.items():
            nw[t + x] = nw.get(t + x, 0) + c
        ways = nw
    print(ways.get(s, 0))
    """,
    inputs=["4 5\n1 2 3 4\n", "3 0\n1 2 3\n", "5 10\n2 3 5 6 8\n", "1 7\n7\n", "6 9\n1 1 1 1 1 4\n", "20 50\n" + arr(rand_list(20, 1, 15)) + "\n"],
)
problem(
    slug="DSA_RB_002", title="N-Queens Count", topic="Recursion and Backtracking", subtopic="Backtracking",
    difficulty="Hard", tags=["Google", "Microsoft"],
    statement="Count the ways to place N queens on an N x N chessboard so that no two queens attack each other.",
    inputFormat="A single integer N.",
    outputFormat="Print the number of solutions.",
    constraints="1 <= N <= 10",
    hints=["Place one queen per row.", "Track used columns and both diagonals (r+c and r-c) in sets."],
    editorial="Backtrack row by row; a column c is valid when the column, r+c and r-c are all unused.",
    time="O(N!)", space="O(N)",
    solution="""
    import sys
    n = int(sys.stdin.read().split()[0])
    cols = set(); d1 = set(); d2 = set()
    def go(r):
        if r == n: return 1
        total = 0
        for c in range(n):
            if c in cols or r + c in d1 or r - c in d2: continue
            cols.add(c); d1.add(r + c); d2.add(r - c)
            total += go(r + 1)
            cols.remove(c); d1.remove(r + c); d2.remove(r - c)
        return total
    print(go(0))
    """,
    inputs=["4\n", "1\n", "2\n", "6\n", "8\n", "10\n"],
)

# ---------------- Greedy ----------------
problem(
    slug="DSA_GREEDY_001", title="Activity Selection", topic="Greedy Algorithms", subtopic="Interval scheduling",
    difficulty="Medium", tags=["Flipkart", "Infosys"],
    statement="There are N activities, each with a start and end time. One person can do one activity at a time; an activity may start exactly when the previous one ends. Print the maximum number of activities that can be done.",
    inputFormat="First line: N. Next N lines: start and end of an activity.",
    outputFormat="Print the maximum number of activities.",
    constraints="1 <= N <= 10^5\n0 <= start < end <= 10^9",
    hints=["Sort by end time and always pick the activity that finishes first."],
    editorial="Greedy by earliest finish time is optimal (exchange argument). O(N log N) for sorting.",
    time="O(N log N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0])
    iv = sorted(((int(d[1+2*i]), int(d[2+2*i])) for i in range(n)), key=lambda x: x[1])
    cnt = 0; last = -1
    for s, e in iv:
        if s >= last: cnt += 1; last = e
    print(cnt)
    """,
    inputs=["6\n1 2\n3 4\n0 6\n5 7\n8 9\n5 9\n", "3\n10 20\n12 25\n20 30\n", "1\n0 5\n", "4\n1 10\n2 3\n3 4\n4 5\n", "3\n1 2\n1 2\n1 2\n",
            (lambda iv: f"{len(iv)}\n" + "\n".join(f"{s} {s + l}" for s, l in iv) + "\n")([(random.randint(0, 10000), random.randint(1, 200)) for _ in range(1000)])],
)
problem(
    slug="DSA_GREEDY_002", title="Minimum Number of Notes", topic="Greedy Algorithms", subtopic="Coin change (canonical)",
    difficulty="Easy", tags=["TCS", "Wipro"],
    statement="Using Indian currency denominations 1, 2, 5, 10, 20, 50, 100, 200, 500 and 2000, print the minimum number of notes/coins that add up to the amount V.",
    inputFormat="A single integer V.",
    outputFormat="Print the minimum count.",
    constraints="1 <= V <= 10^9",
    hints=["For this denomination system, always taking the largest note that fits is optimal."],
    editorial="Greedy from the largest denomination down: count += V // d, V %= d.",
    time="O(number of denominations)", space="O(1)",
    solution="""
    import sys
    v = int(sys.stdin.read().split()[0])
    c = 0
    for d in [2000, 500, 200, 100, 50, 20, 10, 5, 2, 1]:
        c += v // d; v %= d
    print(c)
    """,
    inputs=["70\n", "121\n", "1\n", "2000\n", "3888\n", "999999999\n"],
)

# ---------------- Dynamic Programming ----------------
problem(
    slug="DSA_DP_001", title="Climbing Stairs", topic="Dynamic Programming", subtopic="1D DP",
    difficulty="Easy", tags=["Amazon", "Adobe", "TCS"],
    statement="You can climb 1 or 2 steps at a time. Print the number of distinct ways to reach the top of a staircase with N steps, modulo 1000000007.",
    inputFormat="A single integer N.",
    outputFormat="Print the number of ways modulo 10^9+7.",
    constraints="1 <= N <= 10^6",
    hints=["ways(n) = ways(n-1) + ways(n-2)."],
    editorial="Fibonacci-style DP with two rolling variables. O(N) time, O(1) space.",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    n = int(sys.stdin.read().split()[0]); M = 10**9 + 7
    a, b = 1, 1
    for _ in range(n - 1):
        a, b = b, (a + b) % M
    print(b)
    """,
    inputs=["2\n", "3\n", "1\n", "5\n", "45\n", "1000000\n"],
)
problem(
    slug="DSA_DP_002", title="Longest Increasing Subsequence", topic="Dynamic Programming", subtopic="Patience sorting",
    difficulty="Medium", tags=["Microsoft", "Google"],
    statement="Print the length of the longest strictly increasing subsequence of the array.",
    inputFormat="First line: N. Second line: N integers.",
    outputFormat="Print the LIS length.",
    constraints="1 <= N <= 10^5",
    hints=["An O(N^2) DP works for small N.", "For O(N log N), keep the smallest possible tail for each length and binary-search it."],
    editorial="tails[k] = smallest tail of an increasing subsequence of length k+1; replace with bisect_left. Answer = len(tails).",
    time="O(N log N)", space="O(N)",
    solution="""
    import sys, bisect
    d = sys.stdin.read().split()
    n = int(d[0]); a = list(map(int, d[1:1+n]))
    t = []
    for x in a:
        i = bisect.bisect_left(t, x)
        if i == len(t): t.append(x)
        else: t[i] = x
    print(len(t))
    """,
    inputs=["8\n10 9 2 5 3 7 101 18\n", "6\n0 1 0 3 2 3\n", "7\n7 7 7 7 7 7 7\n", "1\n4\n", "5\n1 2 3 4 5\n", (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(3000, 0, 100000))],
)
problem(
    slug="DSA_DP_003", title="0/1 Knapsack", topic="Dynamic Programming", subtopic="Knapsack",
    difficulty="Medium", tags=["Amazon", "Samsung", "Infosys"],
    statement="There are N items with weights W[i] and values V[i], and a bag of capacity C. Each item can be taken at most once. Print the maximum total value that fits in the bag.",
    inputFormat="First line: N and C. Second line: N weights. Third line: N values.",
    outputFormat="Print the maximum value.",
    constraints="1 <= N <= 1000\n1 <= C <= 10^4\n1 <= W[i] <= 10^4\n0 <= V[i] <= 10^6",
    hints=["dp[c] = best value with capacity c.", "Iterate capacity downwards so each item is used once."],
    editorial="1D DP: for each item, for c from C down to w: dp[c] = max(dp[c], dp[c-w] + v). O(N*C).",
    time="O(N * C)", space="O(C)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, C = int(d[0]), int(d[1])
    w = list(map(int, d[2:2+n])); v = list(map(int, d[2+n:2+2*n]))
    dp = [0] * (C + 1)
    for i in range(n):
        wi, vi = w[i], v[i]
        for c in range(C, wi - 1, -1):
            if dp[c - wi] + vi > dp[c]: dp[c] = dp[c - wi] + vi
    print(dp[C])
    """,
    inputs=["3 50\n10 20 30\n60 100 120\n", "3 4\n4 5 1\n1 2 3\n", "1 5\n10\n100\n", "4 7\n1 3 4 5\n1 4 5 7\n", "2 10\n5 5\n10 10\n",
            (lambda w, v: f"{len(w)} 500\n{arr(w)}\n{arr(v)}\n")(rand_list(100, 1, 100), rand_list(100, 0, 1000))],
)

# ---------------- Graphs ----------------
problem(
    slug="DSA_GRAPH_001", title="Number of Connected Components", topic="Graphs", subtopic="DFS / Union-Find",
    difficulty="Medium", tags=["Amazon", "LinkedIn"],
    statement="An undirected graph has N vertices numbered 1..N and M edges. Print the number of connected components.",
    inputFormat="First line: N and M. Next M lines: u v (an edge).",
    outputFormat="Print the number of components.",
    constraints="1 <= N <= 10^5\n0 <= M <= 2*10^5",
    hints=["Each DFS/BFS from an unvisited vertex discovers exactly one component.", "Union-Find also works."],
    editorial="Union-Find with path compression: start with N components and subtract one for every union that merges two sets.",
    time="O((N + M) α(N))", space="O(N)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n, m = int(d[0]), int(d[1])
    p = list(range(n + 1))
    def f(x):
        while p[x] != x:
            p[x] = p[p[x]]; x = p[x]
        return x
    comps = n
    for i in range(m):
        a, b = f(int(d[2+2*i])), f(int(d[3+2*i]))
        if a != b: p[a] = b; comps -= 1
    print(comps)
    """,
    inputs=["5 3\n1 2\n2 3\n4 5\n", "5 0\n", "1 0\n", "4 4\n1 2\n2 3\n3 4\n4 1\n", "6 2\n1 2\n1 2\n",
            (lambda n, e: f"{n} {len(e)}\n" + "\n".join(f"{a} {b}" for a, b in e) + "\n")(2000, [(random.randint(1, 2000), random.randint(1, 2000)) for _ in range(1500)])],
)
problem(
    slug="DSA_GRAPH_002", title="Shortest Path in an Unweighted Graph", topic="Graphs", subtopic="BFS",
    difficulty="Medium", tags=["Google", "Uber"],
    statement="An undirected graph has N vertices (1..N) and M edges. Print the minimum number of edges on a path from S to T, or -1 if T is unreachable.",
    inputFormat="First line: N M S T. Next M lines: u v.",
    outputFormat="Print the distance or -1.",
    constraints="1 <= N <= 10^5\n0 <= M <= 2*10^5",
    hints=["BFS explores vertices in order of distance."],
    editorial="BFS from S with a distance array; the first time T is reached is the shortest distance.",
    time="O(N + M)", space="O(N + M)",
    solution="""
    import sys
    from collections import deque
    d = sys.stdin.read().split()
    n, m, s, t = map(int, d[:4])
    g = [[] for _ in range(n + 1)]
    for i in range(m):
        a, b = int(d[4+2*i]), int(d[5+2*i]); g[a].append(b); g[b].append(a)
    dist = [-1] * (n + 1); dist[s] = 0; q = deque([s])
    while q:
        u = q.popleft()
        for w in g[u]:
            if dist[w] < 0: dist[w] = dist[u] + 1; q.append(w)
    print(dist[t])
    """,
    inputs=["6 7 1 6\n1 2\n1 3\n2 4\n3 4\n4 5\n5 6\n2 6\n", "4 2 1 4\n1 2\n3 4\n", "1 0 1 1\n", "5 4 1 5\n1 2\n2 3\n3 4\n4 5\n", "3 3 3 1\n1 2\n2 3\n1 3\n",
            (lambda n, e: f"{n} {len(e)} 1 {n}\n" + "\n".join(f"{a} {b}" for a, b in e) + "\n")(1000, [(random.randint(1, 1000), random.randint(1, 1000)) for _ in range(3000)])],
)

# ---------------- Tries ----------------
problem(
    slug="DSA_TRIE_001", title="Count Words With a Prefix", topic="Tries", subtopic="Prefix counts",
    difficulty="Medium", tags=["Google", "Amazon"],
    statement="Insert N lowercase words into a dictionary, then answer Q queries: for each prefix, print how many inserted words start with it (duplicates count separately).",
    inputFormat="First line: N. Second line: N words. Third line: Q. Fourth line: Q prefixes.",
    outputFormat="Print Q lines, one count per query.",
    constraints="1 <= N, Q <= 10^4\n1 <= word length <= 50",
    hints=["Store, at every trie node, how many words pass through it."],
    editorial="Trie with a pass-through counter per node. Insert is O(L); each query walks the prefix and returns the counter (0 if the path breaks).",
    time="O(total characters)", space="O(total characters)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); words = d[1:1+n]; q = int(d[1+n]); qs = d[2+n:2+n+q]
    root = {}
    for w in words:
        node = root
        for c in w:
            node = node.setdefault(c, {})
            node['#'] = node.get('#', 0) + 1
    out = []
    for p in qs:
        node = root
        for c in p:
            if c not in node: node = None; break
            node = node[c]
        out.append(str(node.get('#', 0) if node else 0))
    print("\\n".join(out))
    """,
    inputs=["4\napple app apply ape\n3\nap app b\n", "1\nhello\n2\nh hello\n", "3\nabc abc abd\n2\nab abc\n", "2\nx y\n1\nz\n", "5\ncar card care cart cat\n3\nca car cars\n",
            (lambda ws, ps: f"{len(ws)}\n{' '.join(ws)}\n{len(ps)}\n{' '.join(ps)}\n")(["".join(random.choice("abc") for _ in range(random.randint(1, 6))) for _ in range(500)], ["".join(random.choice("abc") for _ in range(random.randint(1, 3))) for _ in range(100)])],
)
problem(
    slug="DSA_TRIE_002", title="Longest Word Built One Letter at a Time", topic="Tries", subtopic="Trie DFS",
    difficulty="Medium", tags=["Google", "Microsoft"],
    statement="Given N lowercase words, find the longest word such that every prefix of it (of length 1, 2, ...) is also in the list. If several have the same length, print the lexicographically smallest. Print -1 if no word qualifies.",
    inputFormat="First line: N. Second line: N words.",
    outputFormat="Print the word or -1.",
    constraints="1 <= N <= 10^4\n1 <= word length <= 30",
    hints=["Sort the words; a word is buildable if its prefix without the last letter is buildable."],
    editorial="Sort words, keep a set of buildable words seeded with the empty string, and add a word when word[:-1] is buildable. Track the best by (length, then lexicographic order).",
    time="O(N L log N)", space="O(N L)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); ws = sorted(set(d[1:1+n]))
    ok = {""}; best = ""
    for w in sorted(ws, key=lambda x: (len(x), x)):
        if w[:-1] in ok:
            ok.add(w)
            if len(w) > len(best): best = w
    print(best if best else -1)
    """,
    inputs=["5\nw wo wor worl world\n", "7\na banana app appl ap apply apple\n", "2\nab abc\n", "1\nz\n", "6\nb ba bac a ab abc\n", "4\nx xy xyz q\n"],
)

# ---------------- Bit Manipulation ----------------
problem(
    slug="DSA_BIT_001", title="Count Set Bits", topic="Bit Manipulation", subtopic="Brian Kernighan",
    difficulty="Easy", tags=["Qualcomm", "Intel"],
    statement="For each of the Q given non-negative integers, print the number of 1 bits in its binary representation.",
    inputFormat="First line: Q. Second line: Q integers.",
    outputFormat="Print Q counts, space-separated.",
    constraints="1 <= Q <= 10^5\n0 <= x < 2^31",
    hints=["x & (x - 1) clears the lowest set bit."],
    editorial="Repeatedly clear the lowest set bit and count iterations, or use a built-in popcount.",
    time="O(bits)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    q = int(d[0])
    print(" ".join(str(bin(int(x)).count('1')) for x in d[1:1+q]))
    """,
    inputs=["3\n5 7 8\n", "1\n0\n", "2\n2147483647 1\n", "4\n1024 1023 15 16\n", "3\n6 9 12\n", (lambda a: f"{len(a)}\n{arr(a)}\n")(rand_list(1000, 0, 2**31 - 1))],
)
problem(
    slug="DSA_BIT_002", title="Single Number", topic="Bit Manipulation", subtopic="XOR",
    difficulty="Easy", tags=["Amazon", "Apple"],
    statement="Every value in the array appears exactly twice except one, which appears once. Print that value.",
    inputFormat="First line: N (odd). Second line: N integers.",
    outputFormat="Print the single value.",
    constraints="1 <= N <= 10^5",
    hints=["a ^ a = 0 and a ^ 0 = a."],
    editorial="XOR all values; pairs cancel out and the single value remains. O(N) time, O(1) space.",
    time="O(N)", space="O(1)",
    solution="""
    import sys
    d = sys.stdin.read().split()
    n = int(d[0]); r = 0
    for x in d[1:1+n]: r ^= int(x)
    print(r)
    """,
    inputs=["3\n2 2 1\n", "5\n4 1 2 1 2\n", "1\n1\n", "7\n-3 5 5 9 9 -3 100\n", "5\n0 0 7 8 8\n", "9\n1 2 3 4 5 4 3 2 1\n"],
)

# ---------------- Mathematics ----------------
problem(
    slug="DSA_MATH_001", title="GCD and LCM", topic="Mathematics", subtopic="Euclid's algorithm",
    difficulty="Easy", tags=["TCS", "Infosys", "Wipro"],
    statement="Print the greatest common divisor and the least common multiple of two positive integers A and B.",
    inputFormat="A single line with A and B.",
    outputFormat="Print GCD and LCM separated by a space.",
    constraints="1 <= A, B <= 10^9",
    hints=["gcd(a, b) = gcd(b, a mod b).", "lcm(a, b) = a / gcd(a, b) * b."],
    editorial="Euclid's algorithm in O(log min(A, B)); compute LCM as a // g * b to avoid overflow in fixed-width languages.",
    time="O(log min(A, B))", space="O(1)",
    solution="""
    import sys
    a, b = map(int, sys.stdin.read().split()[:2])
    x, y = a, b
    while y: x, y = y, x % y
    print(x, a // x * b)
    """,
    inputs=["12 18\n", "7 13\n", "1 1\n", "1000000000 999999999\n", "48 180\n", "21 6\n"],
)
problem(
    slug="DSA_MATH_002", title="Count Primes up to N", topic="Mathematics", subtopic="Sieve of Eratosthenes",
    difficulty="Medium", tags=["Microsoft", "Cognizant"],
    statement="Print how many prime numbers are less than or equal to N.",
    inputFormat="A single integer N.",
    outputFormat="Print the count of primes <= N.",
    constraints="1 <= N <= 5*10^6",
    hints=["Trial division per number is too slow for large N.", "Cross out multiples of each prime starting from p*p."],
    editorial="Sieve of Eratosthenes: O(N log log N) time, O(N) memory.",
    time="O(N log log N)", space="O(N)",
    solution="""
    import sys
    n = int(sys.stdin.read().split()[0])
    if n < 2: print(0); sys.exit()
    s = bytearray([1]) * (n + 1); s[0] = s[1] = 0
    i = 2
    while i * i <= n:
        if s[i]: s[i*i::i] = bytearray(len(range(i*i, n + 1, i)))
        i += 1
    print(sum(s))
    """,
    inputs=["10\n", "1\n", "2\n", "100\n", "1000000\n", "5000000\n"],
)


def run(solution, data):
    res = subprocess.run([sys.executable, "-c", solution], input=data, capture_output=True, text=True, timeout=60)
    if res.returncode != 0:
        raise RuntimeError(res.stderr)
    return res.stdout.rstrip("\n")


STARTER = {
    "python": "import sys\n\ndef main():\n    data = sys.stdin.read().split()\n    # write your solution here\n\nmain()\n",
    "javascript": "const data = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/);\n// write your solution here\n",
    "java": "import java.util.*;\nimport java.io.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader br = new BufferedReader(new InputStreamReader(System.in));\n        // write your solution here\n    }\n}\n",
    "cpp": "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    // write your solution here\n    return 0;\n}\n",
    "c": "#include <stdio.h>\n\nint main(void) {\n    // write your solution here\n    return 0;\n}\n",
}

out = []
for p in P:
    tests = []
    for i, data in enumerate(p["inputs"]):
        tests.append({"input": data, "expectedOutput": run(p["solution"], data), "hidden": i >= 2})
    out.append({
        "slug": p["slug"], "title": p["title"], "topic": p["topic"], "subtopic": p["subtopic"],
        "difficulty": p["difficulty"], "statement": p["statement"], "inputFormat": p["inputFormat"],
        "outputFormat": p["outputFormat"], "constraints": p["constraints"],
        "samples": [{"input": t["input"], "output": t["expectedOutput"], "explanation": ""} for t in tests[:2]],
        "tests": tests, "hints": p["hints"], "editorial": p["editorial"],
        "referenceSolution": p["solution"], "referenceLanguage": "python",
        "timeComplexity": p["time"], "spaceComplexity": p["space"], "companyTags": p["tags"],
        "starterCode": STARTER, "source": "TILA original",
    })
    print(f"ok  {p['slug']:<16} {len(tests)} tests")

with open(OUT, "w", encoding="utf-8") as f:
    json.dump(out, f, indent=1)
print(f"\nWrote {len(out)} questions to {OUT}")
