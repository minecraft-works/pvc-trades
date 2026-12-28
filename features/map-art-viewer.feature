Feature: The Map Art viewer
  As a player looking at map art
  I want to see a photo large and go from one to the next
  So that I can compare pictures and find where they hang and who sells them

  A photo opens full screen (ADR-049 section 10): ‹ › and the arrow keys go
  through the photos shown, Escape or ✕ close it.

  Background:
    Given a map art shop sells "Sunset", "Unsent" and the bundle "Garden"

  @map-art
  Scenario: The ‹ › buttons go through the photos, and round again
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Chess"
    And I click the viewer's "Next picture" button
    Then the viewer shows "Sunset"
    When I click the viewer's "Next picture" button
    Then the viewer shows "Chess"
    When I click the viewer's "Previous picture" button
    Then the viewer shows "Sunset"

  @map-art @keyboard
  Scenario: The keyboard opens a photo, goes both ways, and Escape gives the focus back
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset" with the keyboard
    Then the viewer shows "Sunset"
    When I go to the previous photo
    Then the viewer shows "Chess"
    When I go to the previous photo
    Then the viewer shows "Sunset"
    When I press Escape in the viewer
    Then the viewer is closed, over the Map Art page
    And the photo "Sunset" has the focus

  @map-art @keyboard @cart
  Scenario: The viewer keeps the focus from photo to photo, and the arrow keys still work after + Cart
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Chess" with the keyboard
    And I press Enter on the viewer's "Next picture"
    Then the viewer shows "Sunset"
    When I press Enter again
    Then the viewer shows "Chess"
    When I go to the next photo
    And I add it to the cart from the viewer
    Then the viewer says it is in the cart
    When I go to the next photo
    Then the viewer shows "Chess"

  @map-art
  Scenario: The older places open for one photo only
    Given players sent "Sunset" seen in 5 item frames and "Chess" seen in 4
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset"
    And I show the viewer's older places
    Then the viewer shows 5 places and offers "Show fewer"
    When I go to the next photo
    Then the viewer shows "Chess"
    And the viewer shows 3 places and offers "Show 1 more"
    When I go to the next photo
    Then the viewer shows 3 places and offers "Show 2 more"

  @map-art
  Scenario: The ✕ closes the viewer, and the page stays
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Chess"
    And I click the viewer's "Close" button
    Then the viewer is closed, over the Map Art page

  @map-art @map
  Scenario: The shop that sells a picture shows on the map
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset"
    And I show the shop that sells it on the map
    Then the shop map should show "Gallery by Ann"

  @map-art @keyboard @back
  Scenario: The viewer's trades link shows the picture's trades, and Back returns to the picture
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset" with the keyboard
    And I press Enter on the viewer's "1 trade →"
    Then the trades show again
    And the search shows the trades of the picture "Sunset"
    When I go back in the browser
    Then the viewer shows "Sunset"
    And the page lists "Chess" then "Sunset"
    And the search shows no picture
    When I press Escape in the viewer
    Then the viewer is closed, over the Map Art page

  @map-art @back
  Scenario: A photo opened large is a step of its own: Back closes it, Forward opens it on the photo it showed
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Chess"
    And I click the viewer's "Next picture" button
    Then the viewer shows "Sunset"
    When I go back in the browser
    Then the viewer is closed, over the Map Art page
    When I go forward in the browser
    Then the viewer shows "Sunset"
    When I press Escape in the viewer
    Then the viewer is closed, over the Map Art page
    When I go back in the browser
    Then the trades show in the table

  @map-art @back
  Scenario: The viewer dismissed by browser cancel does not re-open when returning from another view
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Chess"
    And the browser cancels the open modal dialog
    Then the viewer is closed, over the Map Art page
    When I choose the "Collectables" tab
    Then the Collectables view shows
    When I go back in the browser
    Then the viewer is closed, over the Map Art page

  @map-art @cart
  Scenario: The viewer's cart button puts the trade in the cart
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset"
    And I add it to the cart from the viewer
    Then the viewer says it is in the cart
    And I should see the message "1× Filled map “Sunset” is in the cart"
    And the cart badge should show 1

  @map-art
  Scenario: A picture nobody saw hanging says so, and a single photo has no ‹ ›
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I show only the map art for sale
    And I open the photo "Sunset"
    Then the viewer says nobody said where it hangs
    And the viewer offers no previous or next picture

  @map-art @error
  Scenario: A picture the history Worker no longer has is marked as not loaded
    Given players sent "Sunset" from a shop and "Chess" on its own, but the picture of "Chess" is gone
    And the app is open
    When I open the Map Art page
    And I open the photo "Chess"
    Then the viewer says its picture could not be loaded
    And the viewer's download button is disabled
    When I go to the next photo
    Then the viewer shows "Sunset"
    And the picture is drawn in the game's colours
    And the viewer's download button is enabled

  @map-art @touch
  Scenario: On a touch screen the viewer is all taps, with large buttons
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I tap the photo "Chess"
    Then the viewer's buttons are at least 44 pixels
    When I tap the viewer's "Next picture" button
    Then the viewer shows "Sunset"
    When I tap the viewer's "Close" button
    Then the viewer is closed, over the Map Art page

  @map-art @touch
  Scenario: On a phone the details under the picture hold all they list
    Given players sent "Sunset" seen in 5 item frames and "Chess" seen in 4
    And the screen is a phone's, 390 pixels wide
    And the app is open
    When I open the Map Art page
    And I tap the photo "Sunset"
    And I show the viewer's older places
    Then the viewer's details hold all they list

  @map-art
  Scenario: A photo can be downloaded as a PNG
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset"
    Then clicking the viewer's download button saves "Sunset.png"

  @map-art @keyboard
  Scenario: A photo can be downloaded with the keyboard
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset" with the keyboard
    Then pressing Enter on the viewer's download button saves "Sunset.png"

  @map-art
  Scenario: A photo zooms in to a fixed size of a map pixel and back
    Given players sent "Sunset" from a shop and "Chess" on its own, seen in two item frames
    And the app is open
    When I open the Map Art page
    And I open the photo "Sunset"
    And I press "+" in the viewer
    Then the viewer's picture is zoomed in
    When I press "0" in the viewer
    Then the viewer's picture is fitted