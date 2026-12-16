/// <reference types="node" />

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test, { before } from "node:test";
import { buildProgramGraph, initializeParser, runProgram } from "./traceflow";
import { examples } from "./examples";

before(async () => {
  const languageWasm = new Uint8Array(
    await readFile(new URL("../../public/tree-sitter-cpp.wasm", import.meta.url)),
  );
  const runtimeWasm = fileURLToPath(
    new URL("../../node_modules/web-tree-sitter/tree-sitter.wasm", import.meta.url),
  );
  await initializeParser(languageWasm, runtimeWasm);
});

test("control-flow graph counts for ten small C++ programs", () => {
  const cases = [
    ["int main() {}", 2, 1],
    ["int main() { int x = 1; }", 3, 2],
    ["int main() { int x = 1; x++; }", 3, 2],
    ["int main() { int x = 1; if (x) x++; }", 5, 5],
    ["int main() { int x = 1; if (x) x++; else x--; }", 6, 6],
    ["int main() { int x = 0; while (x < 3) x++; }", 5, 5],
    ["int main() { int x = 0; do { x++; } while (x < 3); }", 5, 5],
    ["int main() { for (int i = 0; i < 3; i++) { int x = i; } }", 6, 6],
    ["int main() { while (true) { break; } }", 4, 4],
    ["int main() { return 0; }", 3, 2],
  ] as const;
  for (const [source, nodeCount, edgeCount] of cases) {
    const graph = buildProgramGraph(source).functions[0]!;
    assert.equal(graph.nodes.length, nodeCount, source);
    assert.equal(graph.edges.length, edgeCount, source);
  }
});

test("binary search finds the requested value at index two", () => {
  const result = runProgram(examples.find((example) => example.name === "Binary search")!.source, "7");
  assert.equal(result.error, undefined);
  assert.equal(result.output.trim(), "2");
  assert.equal(result.variables.$return, 2);
});

test("recursive Fibonacci calculates ten as 55", () => {
  const source = `int fibonacci(int n) {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}
int main() { int answer = fibonacci(10); return answer; }`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.variables.$return, 55);
});

test("class methods can call another method on the same object recursively", () => {
  const source = `#include <iostream>
#include <string>
using namespace std;
class Solution {
public:
  int scoreOfParentheses(string s) { return F(s, 0, s.length()); }
private:
  int F(const string& s, int i, int j) {
    int ans = 0, bal = 0;
    for (int k = i; k < j; ++k) {
      bal += (s[k] == '(' ? 1 : -1);
      if (bal == 0) {
        if (k - i == 1) ans++;
        else ans += 2 * F(s, i + 1, k);
        i = k + 1;
      }
    }
    return ans;
  }
};
int main() {
  Solution solution;
  string a = "()", b = "(())", c = "()()", d = "(()(()))";
  cout << solution.scoreOfParentheses(a) << " " << solution.scoreOfParentheses(b) << " "
       << solution.scoreOfParentheses(c) << " " << solution.scoreOfParentheses(d) << endl;
  return 0;
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output.trim(), "1 2 2 6");
});

test("struct node pointers support construction, arrows, and list traversal", () => {
  const source = `#include <iostream>
using namespace std;
struct Node {
  int val;
  Node* next;
  Node(int x) : val(x), next(nullptr) {}
};
int main() {
  Node* head = new Node(1);
  head->next = new Node(2);
  head->next->next = new Node(3);
  Node* curr = head;
  while (curr != NULL) {
    cout << curr->val << " ";
    curr = curr->next;
  }
  return 0;
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "1 2 3 ");
});

test("LinkedList methods can read and update implicit this fields", () => {
  const source = `#include <iostream>
using namespace std;
struct Node {
  int data;
  Node* next;
  Node(int val) : data(val), next(nullptr) {}
};
class LinkedList {
private:
  Node* head;
public:
  LinkedList() : head(nullptr) {}
  void insert(int val) {
    Node* newNode = new Node(val);
    if (!head) { head = newNode; return; }
    Node* temp = head;
    while (temp->next) temp = temp->next;
    temp->next = newNode;
  }
  void reverse() {
    Node* prev = nullptr;
    Node* current = head;
    Node* next = nullptr;
    while (current) {
      next = current->next;
      current->next = prev;
      prev = current;
      current = next;
    }
    head = prev;
  }
  void printList() {
    Node* temp = head;
    while (temp) {
      cout << temp->data << (temp->next ? " " : "");
      temp = temp->next;
    }
    cout << endl;
  }
};
int main() {
  int n, val;
  cin >> n;
  LinkedList list;
  for (int i = 0; i < n; ++i) { cin >> val; list.insert(val); }
  // Print before and after reversing the list.
  list.printList();
  list.reverse();
  list.printList();
  return 0;
}`;
  const result = runProgram(source, "5 10 20 30 40 50");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "10 20 30 40 50\n50 40 30 20 10\n");
  assert.deepEqual(result.unusedInput, []);
});

test("a no-main class can run a selected second method with scalar input", () => {
  const source = `class Solution {
public:
  int first(int n) { return n + 1; }
  int second(int n) { return n * 10; }
};`;
  const result = runProgram(source, "7", "second");
  assert.equal(result.error, undefined);
  assert.equal(result.output.trim(), "70");
  assert.equal(result.variables.$return, 70);
});

test("a no-main class method accepts nested vector input in Visualise", () => {
  const source = `class Solution {
public:
  int closedIsland(vector<vector<int>>& grid) {
    int rows = grid.size();
    int cols = grid[0].size();
    int closed = 0;
    for (int r = 0; r < rows; r++) {
      for (int c = 0; c < cols; c++) {
        if (grid[r][c] == 0 && r > 0 && c > 0 && r < rows - 1 && c < cols - 1) closed++;
      }
    }
    return closed;
  }
};`;
  const input = "[[1,1,1,1,1,1,1,0],[1,0,0,0,0,1,1,0],[1,0,1,0,1,1,1,0],[1,0,0,0,0,1,0,1],[1,1,1,1,1,1,1,0]]";
  const result = runProgram(source, input, "closedIsland");
  assert.equal(result.error, undefined);
  assert.equal(result.output.trim(), "11");
});

test("std::queue supports push, front, pop, size, and empty", () => {
  const source = `#include <iostream>
#include <queue>
using namespace std;
int main() {
  queue<int> q;
  q.push(10);
  q.push(20);
  cout << q.front() << " " << q.size() << " ";
  q.pop();
  cout << q.front() << " " << q.empty() << endl;
  q.pop();
  cout << q.empty() << endl;
  return 0;
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "10 2 20 0\n1\n");
});

test("stack, deque, priority_queue, and set support common DSA operations", () => {
  const source = `#include <iostream>
#include <stack>
#include <deque>
#include <queue>
#include <set>
using namespace std;
int main() {
  stack<int> s; s.push(1); s.push(2); cout << s.top() << " "; s.pop();
  deque<int> d; d.push_front(2); d.push_back(3); cout << d.front() << d.back() << " "; d.pop_front();
  priority_queue<int> pq; pq.push(4); pq.push(9); cout << pq.top() << " "; pq.pop();
  set<int> values; values.insert(7); values.insert(3); values.insert(7);
  for (int value : values) cout << value;
  cout << " " << values.count(7) << endl;
  return 0;
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "2 23 9 37 1\n");
});

test("unordered_map operator indexing supports graph adjacency lists and frequencies", () => {
  const source = `#include <iostream>
#include <unordered_map>
#include <vector>
using namespace std;
int main() {
  unordered_map<int, vector<int>> graph;
  graph[1].push_back(2);
  graph[1].push_back(3);
  unordered_map<int, int> frequency;
  frequency[7]++;
  frequency[7]++;
  cout << graph[1][0] << graph[1][1] << " " << frequency[7] << " " << graph.size() << endl;
  return 0;
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "23 2 1\n");
});

test("priority_queue with greater comparator produces a min-heap ordering", () => {
  const source = `#include <iostream>
#include <queue>
#include <vector>
using namespace std;
int main() {
  int n, val;
  cin >> n;
  priority_queue<int, vector<int>, greater<int>> minHeap;
  for (int i = 0; i < n; ++i) { cin >> val; minHeap.push(val); }
  while (!minHeap.empty()) {
    cout << minHeap.top() << (minHeap.size() > 1 ? " " : "");
    minHeap.pop();
  }
  cout << endl;
  return 0;
}`;
  const result = runProgram(source, "6 12 4 5 1 19 8");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "1 4 5 8 12 19\n");
});

test("simple class templates instantiate for concrete argument types", () => {
  const source = `#include <iostream>
using namespace std;
template <typename T>
class Box {
  T value;
public:
  Box(T initial) : value(initial) {}
  T get() { return value; }
};
int main() {
  Box<int> box(42);
  cout << box.get() << endl;
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output, "42\n");
});

test("capturing lambdas and vector size constructors run with cin input", () => {
  const source = `#include <iostream>
#include <vector>
using namespace std;
class Solution {
public:
  int countGoodStrings(long long n) {
    if (n == 0) return 0;
    long long mod = 1e9 + 7;
    auto multiply = [&](const vector<vector<long long>>& A, const vector<vector<long long>>& B) {
      vector<vector<long long>> C(2, vector<long long>(2, 0));
      for (int i = 0; i < 2; ++i)
        for (int j = 0; j < 2; ++j)
          for (int k = 0; k < 2; ++k)
            C[i][j] = (C[i][j] + A[i][k] * B[k][j]) % mod;
      return C;
    };
    vector<vector<long long>> T = {{1, 1}, {1, 0}};
    vector<vector<long long>> res = {{1, 0}, {0, 1}};
    long long p = n - 1;
    while (p > 0) {
      if (p & 1) res = multiply(res, T);
      T = multiply(T, T);
      p >>= 1;
    }
    long long fib = res[0][0];
    return (2 * fib) % mod;
  }
};
int main() {
  Solution sol;
  long long n;
  cout << "Enter n: ";
  cin >> n;
  cout << "Result: " << sol.countGoodStrings(n) << endl;
  return 0;
}`;
  const result = runProgram(source, "5");
  const zeroResult = runProgram(source, "0");
  const graph = buildProgramGraph(source);
  assert.equal(result.error, undefined);
  assert.equal(result.output.trim(), "Enter n: Result: 10");
  assert.equal(zeroResult.output.trim(), "Enter n: Result: 0");
  assert.ok(graph.functions.some((fn) => fn.name === "countGoodStrings"));
  assert.ok(graph.functions.some((fn) => fn.name === "multiply"));
  assert.ok(result.snapshots.some((snapshot) => snapshot.nodeId.startsWith("multiply:")));
  assert.ok(result.snapshots.some((snapshot) => snapshot.variables.multiply === "[Function: multiply]"));
  assert.ok(!zeroResult.snapshots.some((snapshot) => snapshot.nodeId.startsWith("multiply:")));
});

test("direct vector size construction and reference range-for read every input value", () => {
  const source = `#include <iostream>
#include <vector>
#include <algorithm>
#include <numeric>
using namespace std;
int main() {
  int n;
  cin >> n;
  vector<int> values(n);
  for (int& value : values) cin >> value;
  sort(values.begin(), values.end(), [](int a, int b) { return a < b; });
  for (int value : values) cout << value << " ";
  cout << accumulate(values.begin(), values.end(), 0);
  return 0;
}`;
  const result = runProgram(source, "5 5 2 4 1 3");
  assert.equal(result.error, undefined);
  assert.ok(result.snapshots.length > 5, "trace should continue past vector construction and input");
  assert.equal(result.output, "1 2 3 4 5 15");
  assert.deepEqual(result.unusedInput, []);
});

test("bubble sort produces ordered values", () => {
  const result = runProgram(examples.find((example) => example.name === "Bubble sort")!.source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.output.trim(), "1 2 3 4 5");
});

test("out-of-bounds access stops with a clear runtime error", () => {
  const result = runProgram("int main() { int values[2] = {4, 8}; return values[2]; }", "");
  assert.match(result.error?.message ?? "", /out of bounds/i);
  assert.equal(result.error?.line, 1);
});

test("run result reports stdin tokens the program never reads", () => {
  const result = runProgram("int main() { int n; cin >> n; cout << n; }", "1 2 3 4 5");
  assert.equal(result.output, "1");
  assert.deepEqual(result.unusedInput, ["2", "3", "4", "5"]);
});

test("a runaway loop stops at the 5,000-step safety limit", () => {
  const result = runProgram("int main() { while (true) { int value = 1; } }", "");
  assert.match(result.error?.message ?? "", /possible infinite loop/i);
  assert.equal(result.snapshots.length, 5_000);
});

test("no-main closedIsland traces nested vectors and pair queues correctly", () => {
  const source = `#include <queue>
using namespace std;
class Solution {
public:
 int closedIsland(vector<vector<int>>& grid) {
  int m=grid.size(); int n=grid[0].size(); vector<vector<bool>> visit(m,vector<bool>(n)); int count=0;
  for(int i=0;i<m;i++) for(int j=0;j<n;j++) if(grid[i][j]==0&&!visit[i][j]&&bfs(i,j,m,n,grid,visit)) count++;
  return count;
 }
 bool bfs(int x,int y,int m,int n,vector<vector<int>>& grid,vector<vector<bool>>& visit) {
  queue<pair<int,int>> q; q.push({x,y}); visit[x][y]=true; bool closed=true; int dx[4]={1,-1,0,0}; int dy[4]={0,0,1,-1};
  while(!q.empty()) { auto p=q.front(); q.pop(); int i=p.first; int j=p.second; if(i==0||j==0||i==m-1||j==n-1) closed=false;
   for(int k=0;k<4;k++) { int nx=i+dx[k], ny=j+dy[k]; if(nx>=0&&nx<m&&ny>=0&&ny<n&&grid[nx][ny]==0&&!visit[nx][ny]) { visit[nx][ny]=true; q.push({nx,ny}); } }
  }
  return closed;
 }
};`;
  const input = "[[1,1,1,1,1,1,1,0],[1,0,0,0,0,1,1,0],[1,0,1,0,1,1,1,0],[1,0,0,0,0,1,0,1],[1,1,1,1,1,1,1,0]]";
  const result = runProgram(source, input, "closedIsland");
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.output.trim(), "2");
});

test("std::array supports fixed size, value-init, fill() and copy-on-assign", () => {
  const source = `int main() {
  array<bool, 8> flags{};
  vector<array<bool, 8>> rows(2);
  flags[3] = true;
  rows[0] = flags;
  flags.fill(false);
  flags[5] = true;
  int firstRow = 0;
  for (int k = 0; k < 8; k++) if (rows[0][k]) firstRow = k;
  return firstRow * 10 + (rows[1][3] ? 1 : 0) + (flags[3] ? 100 : 0);
}`;
  const result = runProgram(source, "");
  assert.equal(result.error, undefined);
  assert.equal(result.variables.$return, 30);
});

test("a long loop keeps running past the trace limit and reports the real output", () => {
  const result = runProgram(`int main() { long long total = 0; for (int i = 0; i < 20000; i++) total += i; return total % 1000; }`, "");
  assert.equal(result.error, undefined);
  assert.match(result.notice ?? "", /first [\d,]+ steps/);
  assert.equal(result.output.trim(), String((19999 * 20000 / 2) % 1000));
});

test("XOR-path DP over array<bool, 1024> matches the native answer", () => {
  const source = `class Solution {
public:
  int minCost(vector<vector<int>>& grid) {
    const int m = grid.size();
    const int n = grid[0].size();
    vector<array<bool, 1024>> dp(n);
    array<bool, 1024> next{};
    dp[0][grid[0][0]] = true;
    for (int i = 0; i < m; i++) {
      for (int j = 0; j < n; j++) {
        if (i == 0 && j == 0) continue;
        const int value = grid[i][j];
        next.fill(false);
        for (int k = 0; k < 1024; k++) {
          if (dp[j][k] || (j > 0 && dp[j - 1][k])) next[k ^ value] = true;
        }
        dp[j] = next;
      }
    }
    for (int k = 0; k < 1024; k++) if (dp[n - 1][k]) return k;
    return -1;
  }
};`;
  assert.equal(runProgram(source, "[[1,2],[3,4]]").output.trim(), "6");
  assert.equal(runProgram(source, "[[5,3,7],[2,6,1],[9,4,8]]").output.trim(), "2");
});
test("bubble sort gives the same output with indexes and with iterators", () => {
  const withIndexes = `#include <iostream>
#include <vector>
using namespace std;
int main() {
  vector<int> values = {5, 2, 4, 1, 3};
  int n = values.size();
  for (int i = 0; i < n; i++) {
    for (int j = 0; j < n - i - 1; j++) {
      if (values[j] > values[j + 1]) swap(values[j], values[j + 1]);
    }
  }
  for (int value : values) cout << value << " ";
  cout << endl;
}`;
  const withIterators = `#include <iostream>
#include <vector>
using namespace std;
int main() {
  vector<int> values = {5, 2, 4, 1, 3};
  bool swapped;
  size_t unsorted_end = values.size();
  do {
    swapped = false;
    for (auto it = values.begin(); it != values.begin() + unsorted_end - 1; ++it) {
      if (*it > *(it + 1)) {
        int temp = *it;
        *it = *(it + 1);
        *(it + 1) = temp;
        swapped = true;
      }
    }
    --unsorted_end;
  } while (swapped);
  for (size_t i = 0; i < values.size(); ++i) cout << values[i] << " ";
  cout << "\\n";
}`;
  const a = runProgram(withIndexes, "");
  const b = runProgram(withIterators, "");
  assert.equal(a.error, undefined);
  assert.equal(b.error, undefined);
  assert.equal(a.output, "1 2 3 4 5 \n");
  assert.equal(b.output, a.output);
  assert.ok(b.snapshots.some((snapshot) => snapshot.variables.it === "→ values[3]"));
});

test("iterators support loops, arithmetic, comparison and writes", () => {
  const program = (body: string) => `#include <iostream>\n#include <vector>\n#include <algorithm>\nusing namespace std;\nint main() { ${body} }`;
  const cases = [
    ["vector<int> v = {1, 2, 3}; for (auto it = v.begin(); it != v.end(); ++it) cout << *it << ' ';", "1 2 3 "],
    ["vector<int> v = {4, 5, 6}; auto it = v.end(); it--; cout << *it << (it - v.begin()) << *(v.end() - 3);", "624"],
    ["vector<int> v = {1, 2, 3, 4}; auto it = v.begin(); it += 2; cout << *it << (it < v.end());", "31"],
    ["vector<int> v = {1, 2, 3}; auto it = v.begin(); *it = 9; swap(*it, *(it + 2)); cout << v[0] << v[2];", "39"],
    ["vector<int> v = {9, 3, 2, 1}; sort(v.begin() + 1, v.end()); for (int x : v) cout << x;", "9123"],
  ] as const;
  for (const [body, expected] of cases) {
    const result = runProgram(program(body), "");
    assert.equal(result.error, undefined, body);
    assert.equal(result.output, expected, body);
  }
});

test("invalid iterator use stops with a clear error instead of a wrong answer", () => {
  const program = (body: string) => `#include <vector>\n#include <iostream>\nusing namespace std;\nint main() { ${body} }`;
  const cases = [
    ["vector<int> v = {1, 2}; cout << *v.end();", /does not point to an element/],
    ["vector<int> v = {1, 2}; auto it = v.begin() - 1;", /outside v/],
    ["vector<int> v; size_t e = v.size(); for (auto it = v.begin(); it != v.begin() + e - 1; ++it) {}", /outside v/],
    ["vector<int> v = {1, 2}; auto it = v.rbegin();", /Reverse iterators/],
    ["vector<int> a = {1}; vector<int> b = {1}; cout << (a.begin() == b.begin());", /different containers/],
  ] as const;
  for (const [body, message] of cases) {
    const result = runProgram(program(body), "");
    assert.match(result.error?.message ?? "", message, body);
  }
});
