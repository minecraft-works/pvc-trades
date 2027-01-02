Feature: Admin shops
  As a player
  I want to see what the server itself sells, apart from player shops
  So that I can compare a player's price with the always-available admin price

  @shops @admin-shops
  Scenario: Picking the admin shops shows only them, with unlimited stock
    Given the app is loaded with player and admin shops
    When I pick "Admin shops" in the Buying menu
    Then the shop filter should show "Admin shops"
    And 3 trades should be displayed
    And every trade should show unlimited stock
    And the address should contain "owner=Server+Admins"

  @shops @admin-shops
  Scenario: The admin shops filter comes back from the address
    Given the app is opened at "?owner=Server+Admins" with player and admin shops
    Then the shop filter should show "Admin shops"
    And 3 trades should be displayed
    When I remove the shop filter
    Then 5 trades should be displayed
    And the address should not contain "owner="

  @shops @admin-shops
  Scenario: The admin shops count follows the search
    Given the app is loaded with player and admin shops
    Then the "Admin shops" row in the Buying menu should read "3 shops · 3 trades"
    When I pick "Food" in the Buying menu
    Then the "Admin shops" row in the Buying menu should read "1 shop · 1 trade"

  @shops @admin-shops
  Scenario: Without admin shops in the data, the menu doesn't offer them
    Given the app is loaded with mock shop data
    Then the Buying menu should not offer "Admin shops"

  # Admin shops report a placeholder stock (93,313) for "unlimited": read as a real stock, its
  # 16 carrots a trade would fill a double chest many times over and strike the offer through
  @shops @admin-shops @error
  Scenario: An admin shop's placeholder stock is not read as a full chest
    Given the app is loaded with player and admin shops
    When I search for "carrot" in the want field
    Then the offer "16 Carrot for 4 Emerald" is listed
    And the row of "16 Carrot for 4 Emerald" is not struck through
    And every trade should show unlimited stock

  # On a touch screen the bar under the menu closes it and tells how many trades the pick leaves
  @shops @admin-shops @touch
  Scenario: On a touch screen the admin shops are picked with a tap, the bar telling their trades
    Given the app is loaded with player and admin shops
    When I tap the Buying field
    And I tap "Admin shops" in the Buying menu
    Then the bar under the menu should read "Show 3 trades"
    When I tap the bar under the menu
    Then the shop filter should show "Admin shops"
    And every trade should show unlimited stock

  @shops @admin-shops @keyboard
  Scenario: The admin shops are picked with the arrows and Enter, and Backspace removes them
    Given the app is loaded with player and admin shops
    When I open the Buying menu with the keyboard
    And I arrow down to "Admin shops" in the Buying menu
    And I press "Enter"
    Then the Buying menu should be closed
    And the shop filter should show "Admin shops"
    And 3 trades should be displayed
    And the want field should be focused
    When I press "Backspace"
    Then the shop filter should be hidden
    And 5 trades should be displayed
