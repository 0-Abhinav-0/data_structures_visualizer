#include <bits/stdc++.h>
using namespace std;

// Ways to climb n stairs taking 1 or 2 steps (bottom-up DP).
int main() {
    int n;
    cin >> n;
    vector<int> dp(n + 1, -1);
    dp[0] = 1;
    dp[1] = 1;
    for (int i = 2; i <= n; i++) {
        dp[i] = dp[i - 1] + dp[i - 2];
    }
    cout << dp[n] << endl;
    return 0;
}
