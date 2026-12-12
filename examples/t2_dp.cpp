#include <bits/stdc++.h>
using namespace std;

// Ninja's training: each day pick one of 3 tasks, never the same task
// two days in a row. dp[day][last] = best points for days 0..day when
// task `last` was done on day+1 (last == 3 means "no restriction").
int f(int day, int last, vector<vector<int>>& mat, vector<vector<int>>& dp) {
    if (dp[day][last] != -1) return dp[day][last];
    if (day == 0) {
        int best = 0;
        for (int t = 0; t < 3; t++)
            if (t != last) best = max(best, mat[0][t]);
        return dp[day][last] = best;
    }
    int best = 0;
    for (int t = 0; t < 3; t++) {
        if (t != last) {
            int pts = mat[day][t] + f(day - 1, t, mat, dp);
            best = max(best, pts);
        }
    }
    return dp[day][last] = best;
}

int maximumPoints(vector<vector<int>>& mat, int n) {
    vector<vector<int>> dp(n, vector<int>(4, -1));
    return f(n - 1, 3, mat, dp);
}

int main() {
    int n;
    cin >> n;
    vector<vector<int>> mat(n, vector<int>(3));
    for (auto& row : mat)
        for (auto& x : row) cin >> x;
    cout << maximumPoints(mat, n) << endl;
    return 0;
}
