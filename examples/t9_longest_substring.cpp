#include <bits/stdc++.h>
using namespace std;

// Longest substring without repeating characters (sliding window).
int main() {
    string s;
    cin >> s;
    unordered_set<char> seen;
    int l = 0, best = 0;
    for (int r = 0; r < (int)s.size(); r++) {
        while (seen.count(s[r])) {
            seen.erase(s[l]);
            l++;
        }
        seen.insert(s[r]);
        best = max(best, r - l + 1);
    }
    cout << best << endl;
    return 0;
}
