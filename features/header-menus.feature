Feature: Cart and watchlist menus
  As a player
  I want to right-click the cart or watchlist button
  So that I can share it or clear it without opening the dialog

  Background:
    Given the app is loaded with mock shop data

  @header-menu @touch
  Scenario: A long press on the cart button opens its menu instead of the cart
    Given I add a trade to the cart
    When I long-press the cart button
    Then the header menu should offer "Clear"
    And the cart dialog should be closed

  @header-menu
  Scenario: Clearing the cart needs a second click
    Given I add a trade to the cart
    When I right-click the cart button
    And I choose "Clear" from the header menu
    Then the header menu should offer "Click again to clear"
    And the cart badge should still show "1"
    When I choose "Click again to clear" from the header menu
    Then the cart badge should be hidden
    And the context menu should be closed

  @header-menu
  Scenario: An empty cart has nothing to share or clear
    When I right-click the cart button
    Then every action of the header menu should be disabled

  @header-menu @share
  Scenario: Share the cart from its menu
    Given the browser can use the clipboard
    And I add a trade to the cart
    When I right-click the cart button
    And I choose "Share" from the header menu
    Then I should see the message "Link copied"
    And the clipboard should hold a link to the "Emerald for Diamond" trade

  @header-menu
  Scenario: Clearing the watchlist needs a second click
    Given I have "Diamond" in my favorites
    When I right-click the watchlist button
    And I choose "Clear" from the header menu
    Then the header menu should offer "Click again to clear"
    And the favorites badge should show 1
    When I choose "Click again to clear" from the header menu
    Then the favorites badge should be hidden
    And the context menu should be closed

  @header-menu @share
  Scenario: A shared watchlist link shows only those items
    Given the browser can use the clipboard
    And I have "Diamond" in my favorites
    When I right-click the watchlist button
    And I choose "Share" from the header menu
    Then I should see the message "Link copied"
    When I open the copied watchlist link without a watchlist of my own
    Then the list should show only the items of the link
    And I should see the message "Showing 1 item from a shared watchlist"
    And the favorites button should show active state
    When I choose "Watch them too" in the message
    Then the favorites badge should show 1
    And the list should show only the items of the link

  @header-menu @share
  Scenario: Turning the filter off drops a shared watchlist
    Given the browser can use the clipboard
    And I have "Diamond" in my favorites
    When I right-click the watchlist button
    And I choose "Share" from the header menu
    And I open the copied watchlist link without a watchlist of my own
    And I click the favorites filter button
    Then I should see all trades

  @header-menu @share @copy @keyboard @error
  Scenario: A watchlist link the browser won't copy shows selected, to copy by hand
    Given the browser refuses to copy
    And I have "Diamond" in my favorites
    When I right-click the watchlist button
    And I choose "Share" from the header menu
    Then the copy dialog should show the link to my watchlist, selected
    When I press "Escape"
    Then the copy dialog should be closed

  @header-menu @share @error
  Scenario: An invalid watchlist link only shows a message
    When I open a watchlist link with the text "%E0%A4%A"
    Then I should see the message "This watchlist link is invalid or too long"
    And I should see all trades
